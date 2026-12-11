-- Paddle como proveedor de suscripciones, junto a PayPal.
-- La prueba empieza con el pago alojado en Paddle; el webhook deja la fila en
-- onboarding_trial_checkouts y complete_business_onboarding la convierte en
-- una suscripción ya activa (sin activación del servidor, a diferencia de PayPal).

alter table public.subscriptions add column paddle_subscription_id text unique;

alter table public.onboarding_trial_checkouts
  alter column paypal_subscription_id drop not null,
  alter column approval_url drop not null,
  add column paddle_subscription_id text unique,
  add column trial_ends_at timestamptz,
  add constraint onboarding_trial_checkouts_provider_check
    check (paypal_subscription_id is not null or paddle_subscription_id is not null);

create or replace function public.complete_business_onboarding(p_owner_id uuid, p_config jsonb)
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

  if checkout.paddle_subscription_id is not null then
    insert into public.subscriptions (
      business_id, plan, status, paddle_subscription_id, current_period_start,
      current_period_end, requires_server_activation, signup_trial, trial_ends_at
    ) values (
      target_id, checkout.plan, 'active', checkout.paddle_subscription_id,
      now(), coalesce(checkout.trial_ends_at, now()), false, true, checkout.trial_ends_at
    );
  else
    insert into public.subscriptions (
      business_id, plan, status, paypal_subscription_id, current_period_start,
      current_period_end, requires_server_activation, signup_trial
    ) values (
      target_id, checkout.plan, 'approval_pending', checkout.paypal_subscription_id,
      now(), now(), true, true
    );
  end if;
  delete from public.onboarding_trial_checkouts where owner_id = p_owner_id;
  return target_id;
end;
$$;
revoke all on function public.complete_business_onboarding(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.complete_business_onboarding(uuid,jsonb) to service_role;
