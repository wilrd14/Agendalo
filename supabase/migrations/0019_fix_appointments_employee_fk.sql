-- 001 creó appointments.employee_id apuntando a public.users, y 0011 usa
-- "add column if not exists", así que en una base nueva la FK queda mal.
-- La base de producción ya apunta a public.employees; esto alinea el repo.
alter table public.appointments
  drop constraint if exists appointments_employee_id_fkey;

alter table public.appointments
  add constraint appointments_employee_id_fkey
  foreign key (employee_id) references public.employees(id) on delete set null;
