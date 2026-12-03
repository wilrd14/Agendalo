-- Legacy checkouts remain false: old PayPal approval URLs may activate on their own.
alter table public.subscriptions
  add column if not exists requires_server_activation boolean not null default false;
