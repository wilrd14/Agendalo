-- PayPal no puede quedar activo sin una tasa de conversión > 0.
--
-- Los métodos de pago se guardan desde el panel directamente con el cliente
-- de Supabase (RLS solo comprueba que sea el dueño), así que la regla se
-- impone en la BD. Antes, la pantalla arrancaba los métodos sin fila como
-- activos y al guardar la transferencia se creaba PayPal activo con
-- paypal_conversion_rate NULL.
--
-- 1. Corregir los datos existentes: PayPal activo sin tasa válida pasa a
--    desactivado (en la reserva pública ya no se ofrecía: la página exige
--    tasa > 0, así que no cambia lo que ve el cliente).
UPDATE public.business_payment_methods
SET is_enabled = false,
    updated_at = now()
WHERE type = 'paypal'
  AND is_enabled
  AND (paypal_conversion_rate IS NULL OR paypal_conversion_rate <= 0);

-- 2. Por defecto un método nuevo arranca desactivado.
ALTER TABLE public.business_payment_methods
  ALTER COLUMN is_enabled SET DEFAULT false;

-- 3. La regla.
ALTER TABLE public.business_payment_methods
  DROP CONSTRAINT IF EXISTS business_payment_methods_paypal_rate_check;

ALTER TABLE public.business_payment_methods
  ADD CONSTRAINT business_payment_methods_paypal_rate_check
  CHECK (
    type <> 'paypal'
    OR NOT is_enabled
    OR (paypal_conversion_rate IS NOT NULL AND paypal_conversion_rate > 0)
  );
