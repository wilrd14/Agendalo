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
        business_id, service_id, employee_id, client_id, date, start_time, end_time,
        status, notes, cancel_token, deposit_amount, deposit_status
      ) values (
        s.business_id, s.service_id, p_employee_id, p_client_id, s.appointment_date,
        s.start_time, s.end_time, 'confirmed', s.notes, s.cancel_token,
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
