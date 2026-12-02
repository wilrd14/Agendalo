-- Cada negocio cobra por PayPal en su propia cuenta.
--
-- Antes todos los pagos online entraban a la cuenta PayPal de Agendalo. Ahora
-- la orden se crea con `payee.email_address` = el correo PayPal del negocio,
-- así el dinero llega directo al dueño.
--
-- Además la tasa deja de ser obligatoria: si el dueño no fija una, el cobro
-- usa la del Banco Central del día (Divisa.do). La regla de 0025 exigía tasa
-- > 0 con PayPal activo y rechazaría ese guardado.

-- 1. El correo de la cuenta PayPal del negocio.
ALTER TABLE public.business_payment_methods
  ADD COLUMN IF NOT EXISTS paypal_email text;

-- 2. PayPal activo sin correo no puede cobrar a nadie: se desactiva hasta que
--    el dueño registre su cuenta (si no, el pago seguiría yendo a Agendalo).
UPDATE public.business_payment_methods
SET is_enabled = false,
    updated_at = now()
WHERE type = 'paypal'
  AND is_enabled
  AND (paypal_email IS NULL OR btrim(paypal_email) = '');

-- Una tasa guardada <= 0 (posible en filas desactivadas) pasa a «automática».
UPDATE public.business_payment_methods
SET paypal_conversion_rate = NULL
WHERE paypal_conversion_rate <= 0;

-- 3. Reemplaza la regla de 0025.
ALTER TABLE public.business_payment_methods
  DROP CONSTRAINT IF EXISTS business_payment_methods_paypal_rate_check;

ALTER TABLE public.business_payment_methods
  DROP CONSTRAINT IF EXISTS business_payment_methods_paypal_account_check;

ALTER TABLE public.business_payment_methods
  ADD CONSTRAINT business_payment_methods_paypal_account_check
  CHECK (
    -- la tasa es opcional, pero si se fija debe ser positiva
    (paypal_conversion_rate IS NULL OR paypal_conversion_rate > 0)
    AND (
      type <> 'paypal'
      OR NOT is_enabled
      OR paypal_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    )
  );
