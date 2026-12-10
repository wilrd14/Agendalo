-- Signup trial checkouts are private, cannot be activated from a PayPal link,
-- and are moved into subscriptions in the same transaction that creates a business.
create table public.onboarding_trial_checkouts (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null check (plan in ('basic','pro')),
  paypal_subscription_id text not null unique,
  approval_url text not null,
  created_at timestamptz not null default now(),
  approved_at timestamptz
);
alter table public.onboarding_trial_checkouts enable row level security;
revoke all on public.onboarding_trial_checkouts from public, anon, authenticated;
grant select, insert, update, delete on public.onboarding_trial_checkouts to service_role;

alter table public.businesses add column signup_trial_required boolean not null default false;
alter table public.subscriptions add column signup_trial boolean not null default false;
alter table public.subscriptions add column trial_ends_at timestamptz;

create table public.trial_reminder_receipts (
  subscription_id uuid references public.subscriptions(id) on delete cascade,
  days_before integer not null check (days_before in (1,3)),
  sent_at timestamptz not null default now(),
  primary key (subscription_id, days_before)
);
alter table public.trial_reminder_receipts enable row level security;
revoke all on public.trial_reminder_receipts from public, anon, authenticated;
grant select, insert on public.trial_reminder_receipts to service_role;
create index subscriptions_active_trial_end_idx on public.subscriptions(trial_ends_at)
  where signup_trial and status = 'active';

alter function public.complete_business_onboarding(uuid, jsonb)
  rename to persist_business_onboarding;
revoke execute on function public.persist_business_onboarding(uuid, jsonb) from service_role;

create function public.complete_business_onboarding(p_owner_id uuid, p_config jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  checkout public.onboarding_trial_checkouts%rowtype;
  target_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner_id::text,0));
  select id into target_id from public.businesses where owner_id = p_owner_id limit 1;
  if target_id is not null then return target_id; end if;

  select * into checkout from public.onboarding_trial_checkouts
    where owner_id = p_owner_id for update;
  if not found or checkout.approved_at is null
     or checkout.created_at < now() - interval '2 hours'
     or checkout.plan is distinct from p_config->>'plan'
  then
    raise exception using errcode = '42501', message = 'Trial approval required';
  end if;

  target_id := public.persist_business_onboarding(p_owner_id, p_config);
  update public.businesses set signup_trial_required = true where id = target_id;
  insert into public.subscriptions (
    business_id, plan, status, paypal_subscription_id, current_period_start,
    current_period_end, requires_server_activation, signup_trial
  ) values (
    target_id, checkout.plan, 'approval_pending', checkout.paypal_subscription_id,
    now(), now(), true, true
  );
  delete from public.onboarding_trial_checkouts where owner_id = p_owner_id;
  return target_id;
end;
$$;
revoke all on function public.complete_business_onboarding(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.complete_business_onboarding(uuid,jsonb) to service_role;

-- The server onboarding RPC is the only entry point for creating a business.
-- Deletion must likewise pass through account closure so billing is reconciled.
drop policy if exists "Authenticated users can create business" on public.businesses;
drop policy if exists "Business owners can delete own business" on public.businesses;

create function public.guard_business_signup_trial()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if current_user in ('anon','authenticated') and
    (new.signup_trial_required is distinct from old.signup_trial_required or
     new.onboarding_plan is distinct from old.onboarding_plan)
  then
    raise exception using errcode = '42501', message = 'Trial status is server-managed';
  end if;
  return new;
end;
$$;
create trigger guard_business_signup_trial before update on public.businesses
for each row execute function public.guard_business_signup_trial();
