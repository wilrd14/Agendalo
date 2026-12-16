-- Checkout de Paddle sin depender del webhook.
-- Se guarda el id de la transacción al abrir el checkout: Facturación y el alta
-- confirman el pago consultando la transacción en Paddle (como `activate` con
-- PayPal). El webhook sigue siendo la otra vía; ambas son idempotentes.

alter table public.subscriptions add column paddle_transaction_id text unique;

alter table public.onboarding_trial_checkouts
  add column paddle_transaction_id text unique,
  drop constraint onboarding_trial_checkouts_provider_check,
  add constraint onboarding_trial_checkouts_provider_check
    check (paypal_subscription_id is not null or paddle_subscription_id is not null
      or paddle_transaction_id is not null);
