-- El solape de citas pasa de «por negocio» a «por empleado».
--
-- Por qué: el plan Pro promete «Hasta 5 empleados con horarios propios». Con
-- el constraint de la migración 0021 (business_id =, rango &&) un negocio con
-- 5 barberos solo podía tener una cita activa a la vez. Ahora dos citas solo
-- chocan si son del mismo negocio, del MISMO empleado y se solapan.
--
-- Citas sin empleado (employee_id null): negocios sin empleados y citas
-- antiguas. coalesce(employee_id, '0000…') las agrupa en un «empleado vacío»:
-- chocan entre sí (un negocio sin empleados sigue con la regla por negocio),
-- pero NO bloquean a los empleados ni los empleados a ellas. Decisión
-- documentada: las citas antiguas sin empleado no bloquean a nadie salvo a
-- otras sin empleado. (La aplicación es algo más estricta: una reserva nueva
-- sin empleado revisa todas las citas del negocio; ver hasOverlappingAppointment.)
--
-- Igual que en 0021: intervalos semiabiertos '[)' (la que termina a las 10:00
-- no choca con la que empieza a las 10:00) y solo cuentan pending/confirmed.
-- La segunda inserción simultánea falla con 23P01 (exclusion_violation), que
-- las rutas traducen a 409 «Ese horario ya no está disponible, elige otro.».
--
-- Este constraint es MÁS permisivo que el de 0021 (todo par que choca aquí
-- también chocaba allí), así que si 0021 ya está aplicada no hay citas
-- existentes que impidan crearlo. Si 0021 no se aplicó, búscalas antes con:
--
--   select a.id, b.id, a.business_id, a.employee_id, a.date,
--          a.start_time, a.end_time, b.start_time, b.end_time
--   from public.appointments a
--   join public.appointments b
--     on a.business_id = b.business_id
--    and a.employee_id is not distinct from b.employee_id
--    and a.date = b.date
--    and a.id < b.id
--    and a.start_time < b.end_time
--    and b.start_time < a.end_time
--   where a.status in ('pending', 'confirmed')
--     and b.status in ('pending', 'confirmed');

-- btree_gist (ya creada en 0021) permite combinar igualdad de uuid con el
-- solape de rangos (&&) en un mismo índice GiST. En Supabase vive en el
-- esquema extensions, que está en el search_path.
create extension if not exists btree_gist with schema extensions;

alter table public.appointments
  drop constraint if exists appointments_no_overlap;

-- Un elemento de exclusión puede ser una expresión; debe ir entre paréntesis.
alter table public.appointments
  add constraint appointments_no_overlap_per_employee
  exclude using gist (
    business_id with =,
    (coalesce(employee_id, '00000000-0000-0000-0000-000000000000'::uuid)) with =,
    (tsrange(date + start_time, date + end_time, '[)')) with &&
  )
  where (status in ('pending', 'confirmed'));
