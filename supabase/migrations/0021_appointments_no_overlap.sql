-- Impide a nivel de base de datos que un negocio tenga dos citas activas
-- (pendientes o confirmadas) que se solapen el mismo día.
--
-- La reserva pública y el camino PayPal ya revisan el solape antes de
-- insertar, pero dos reservas simultáneas pueden pasar ese chequeo a la vez.
-- Con este constraint la segunda inserción falla con el código 23P01
-- (exclusion_violation), que la ruta POST /api/appointments/create traduce a
-- un 409 «Ese horario ya no está disponible, elige otro.».
--
-- El solape es por negocio (no por empleado), la misma regla que usa la
-- aplicación. Los intervalos son semiabiertos '[)': una cita que termina a
-- las 10:00 no choca con otra que empieza a las 10:00. Las citas canceladas
-- o completadas no cuentan.
--
-- IMPORTANTE: si ya existen citas activas solapadas (por ejemplo, la doble
-- reserva detectada en la QA), crear el constraint falla. Antes de aplicar
-- esta migración, búscalas y cancela o mueve una de cada par:
--
--   select a.id, b.id, a.business_id, a.date, a.start_time, a.end_time,
--          b.start_time, b.end_time
--   from public.appointments a
--   join public.appointments b
--     on a.business_id = b.business_id
--    and a.date = b.date
--    and a.id < b.id
--    and a.start_time < b.end_time
--    and b.start_time < a.end_time
--   where a.status in ('pending', 'confirmed')
--     and b.status in ('pending', 'confirmed');

-- btree_gist permite combinar la igualdad de business_id (uuid) con el solape
-- de rangos (&&) en un mismo índice GiST.
create extension if not exists btree_gist with schema extensions;

alter table public.appointments
  add constraint appointments_no_overlap
  exclude using gist (
    business_id with =,
    tsrange(date + start_time, date + end_time, '[)') with &&
  )
  where (status in ('pending', 'confirmed'));
