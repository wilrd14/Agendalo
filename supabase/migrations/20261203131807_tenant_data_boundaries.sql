-- The public site reads narrow server-side projections, not these private tables.
DROP POLICY IF EXISTS "Anyone can view businesses" ON public.businesses;
CREATE POLICY "Business owners can view own business"
  ON public.businesses FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Public read employees" ON public.employees;
DROP POLICY IF EXISTS "Anyone can view availability" ON public.availability;
REVOKE SELECT ON public.businesses, public.employees, public.availability FROM PUBLIC, anon;
GRANT SELECT ON public.businesses, public.employees, public.availability TO authenticated, service_role;

-- The existing signed-in read policies remain; browser clients must use the
-- ownership/state-checked application routes for financial and booking writes.
DROP POLICY IF EXISTS "Authenticated users can create appointments" ON public.appointments;
DROP POLICY IF EXISTS "Business owners can update own appointments" ON public.appointments;
DROP POLICY IF EXISTS "Business owners can insert own payments" ON public.payments;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.appointments, public.payments
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.appointments, public.payments TO service_role;

-- PostgreSQL requires a referenced composite unique key. Existing IDs are
-- globally unique, so these indexes cannot collide on historical data.
CREATE UNIQUE INDEX services_business_id_id_uidx ON public.services (business_id, id);
CREATE UNIQUE INDEX employees_business_id_id_uidx ON public.employees (business_id, id);
CREATE UNIQUE INDEX appointments_business_id_id_uidx ON public.appointments (business_id, id);

-- Keep existing FK names and exactly one relation per pair for PostgREST
-- embeds. NOT VALID checks every new/changed relationship, but avoids
-- rewriting/deleting old records if a legacy tenant mismatch exists. Audit
-- those rows and VALIDATE CONSTRAINT after an explicitly approved cleanup.
ALTER TABLE public.appointments
  DROP CONSTRAINT appointments_service_id_fkey,
  ADD CONSTRAINT appointments_service_id_fkey
    FOREIGN KEY (business_id, service_id) REFERENCES public.services (business_id, id)
    ON DELETE CASCADE NOT VALID,
  DROP CONSTRAINT appointments_employee_id_fkey,
  ADD CONSTRAINT appointments_employee_id_fkey
    FOREIGN KEY (business_id, employee_id) REFERENCES public.employees (business_id, id)
    ON DELETE SET NULL (employee_id) NOT VALID;

ALTER TABLE public.payments
  DROP CONSTRAINT payments_appointment_id_fkey,
  ADD CONSTRAINT payments_appointment_id_fkey
    FOREIGN KEY (business_id, appointment_id) REFERENCES public.appointments (business_id, id)
    ON DELETE SET NULL (appointment_id) NOT VALID;

NOTIFY pgrst, 'reload schema';
