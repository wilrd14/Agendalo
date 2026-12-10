-- 0022: payment_sessions guarda el empleado elegido al reservar con PayPal.
-- Antes la cita creada al finalizar el pago perdía el empleado (quedaba
-- employee_id null). Si el empleado se borra, la sesión no se rompe.
ALTER TABLE public.payment_sessions
  ADD COLUMN IF NOT EXISTS employee_id uuid NULL
    REFERENCES public.employees(id) ON DELETE SET NULL;
