-- Booking contact is data supplied for this appointment, not an account profile.
-- Existing links are retained for reviewing historical records, but unproven
-- links must not grant client history or owner access to a global profile.
alter table public.appointments
  alter column client_id drop not null,
  add column client_contact_name text,
  add column client_contact_email text,
  add column client_contact_phone text,
  add column client_identity_verified boolean not null default false,
  add constraint appointments_verified_client_binding
    check (not client_identity_verified or (client_id is not null and client_contact_email is not null));

alter table public.payment_sessions
  add column verified_client_id uuid references public.users (id) on delete set null;

create index if not exists appointments_verified_client_history_idx
  on public.appointments (client_id, date desc) where client_identity_verified;

-- Recover only checkout contact actually stored for this specific legacy
-- appointment. Never copy a global account profile or infer an identity by email.
with recorded as (
  select p.appointment_id, nullif(btrim(s.client_name),'') as contact_name,
    nullif(lower(btrim(s.client_email)),'') as contact_email,
    nullif(btrim(s.client_phone),'') as contact_phone,
    count(*) over (partition by p.appointment_id) as match_count
  from public.payments p
  join public.payment_sessions s
    on s.business_id = p.business_id and s.paypal_capture_id = p.paypal_transaction_id
  join public.appointments a
    on a.id = p.appointment_id and a.business_id = s.business_id and a.service_id = s.service_id
  where p.method = 'paypal' and p.status = 'completed' and s.status = 'completed'
)
update public.appointments a set
  client_contact_name = r.contact_name,
  client_contact_email = r.contact_email,
  client_contact_phone = r.contact_phone
from recorded r where r.appointment_id = a.id and r.match_count = 1;

drop policy if exists "Business owners can view their clients" on public.users;
drop policy if exists "Users can view own appointments" on public.appointments;
create policy "Owners and verified clients can read appointments"
  on public.appointments for select to authenticated
  using (
    (client_identity_verified and client_id = (select auth.uid()))
    or exists (
      select 1 from public.businesses b
      where b.id = appointments.business_id and b.owner_id = (select auth.uid())
    )
  );

-- Existing application service role keeps its prior RPC contract. The only
-- authoritative link is the verified value stored at checkout creation.
-- Commit appointment, receipt and session atomically. A row lock serializes
-- retries and simultaneous PayPal return/webhook requests for the same order.
create or replace function public.complete_paypal_booking(
  p_session_id uuid,
  p_order_id text,
  p_capture_id text,
  p_amount_usd numeric,
  p_employee_id uuid,
  p_client_id uuid,
  p_bookable boolean
)
returns table (outcome text, appointment_id uuid)
language plpgsql
set search_path = ''
as $$
declare
  s public.payment_sessions%rowtype;
  booked_id uuid;
begin
  select * into s from public.payment_sessions ps where ps.id = p_session_id for update;
  if not found or s.paypal_order_id is distinct from p_order_id
    or s.amount_usd is distinct from p_amount_usd
    or (p_client_id is not null and p_client_id is distinct from s.verified_client_id)
    or nullif(p_capture_id, '') is null
    or (s.paypal_capture_id is not null and s.paypal_capture_id <> p_capture_id)
  then
    raise exception 'PayPal capture does not match the checkout';
  end if;

  if s.status = 'completed' then
    return query select 'already_completed'::text, p.appointment_id
      from public.payments p
      where p.paypal_transaction_id = p_capture_id and p.business_id = s.business_id
      limit 1;
    if not found then return query select 'already_completed'::text, null::uuid; end if;
    return;
  end if;

  if s.status = 'failed' then
    return query select 'conflict'::text, null::uuid;
    return;
  end if;

  if p_bookable is true and s.status = 'pending' then
    begin
      insert into public.appointments (
        business_id, service_id, employee_id, client_id, client_identity_verified,
        client_contact_name, client_contact_email, client_contact_phone,
        date, start_time, end_time, status, notes, cancel_token, deposit_amount, deposit_status
      ) values (
        s.business_id, s.service_id, p_employee_id, s.verified_client_id, s.verified_client_id is not null,
        nullif(btrim(s.client_name), ''), nullif(lower(btrim(s.client_email)), ''), nullif(btrim(s.client_phone), ''),
        s.appointment_date, s.start_time, s.end_time, 'confirmed', s.notes, s.cancel_token,
        case when s.session_type = 'deposit' then s.amount_dop end,
        (case when s.session_type = 'deposit' then 'paid' else 'unpaid' end)::public.deposit_status
      ) returning id into booked_id;
    exception when exclusion_violation then
      -- A different booking took the slot while payment was in review.
      booked_id := null;
    end;
  end if;

  if booked_id is null then
    update public.payment_sessions set status = 'failed', paypal_capture_id = p_capture_id
      where id = s.id;
    return query select 'conflict'::text, null::uuid;
    return;
  end if;

  insert into public.payments (
    business_id, appointment_id, amount, currency, method, status, paypal_transaction_id, is_deposit
  ) values (
    s.business_id, booked_id, p_amount_usd, 'USD', 'paypal', 'completed',
    p_capture_id, s.session_type = 'deposit'
  );
  update public.payment_sessions set status = 'completed', paypal_capture_id = p_capture_id
    where id = s.id;

  return query select 'booked'::text, booked_id;
end;
$$;

revoke all on function public.complete_paypal_booking(uuid, text, text, numeric, uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.complete_paypal_booking(uuid, text, text, numeric, uuid, uuid, boolean)
  to service_role;

notify pgrst, 'reload schema';
