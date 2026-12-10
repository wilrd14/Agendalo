-- El dueño puede registrar desde el panel pagos recibidos en efectivo, además
-- de por transferencia. Se reemplaza el check de método para admitir 'cash'.
alter table public.payments
  drop constraint if exists payments_method_check;

alter table public.payments
  add constraint payments_method_check
  check (method in ('paypal', 'transfer', 'cash'));
