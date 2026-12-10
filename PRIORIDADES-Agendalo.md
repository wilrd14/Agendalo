# Prioridades — Agendalo

Actualizado: 3 de noviembre de 2026. Enfoque actual: **pulir lo que existe y probarlo**. Twilio/SMS queda para una versión futura. Dominio de producción previsto: **agendalo.dev** (aún sin comprar).

## P0 — En curso

| # | Tarea | Responsable | Estado |
|---|---|---|---|
| 1 | Rediseño del UI (nuevo mundo visual): landing en `/`, página pública de reserva, login/registro y dashboard | Claude (dirección) + subagentes por superficie | Eligiendo dirección visual |
| 2 | Crear planes de suscripción PayPal (Basic US$85, Pro US$170) con un script reutilizable; IDs de sandbox en `.env.local` | Subagente (`feat/paypal-planes`) | En curso |
| 3 | Dominio `agendalo.dev` en código y docs; quitar la promesa de "sin comisión" | Subagente (`docs/dominio-us-comision`) | En curso |
| 4 | Tests automatizados: `src/lib/ics.ts`, `appointments-manager`, `services-manager`, `payments-list` | Subagente (`test/cobertura-managers-ics`) | En curso |

## P1 — Pruebas manuales en sandbox (después del rediseño, para no probar dos veces)

Las ejecuta un subagente con el navegador, una a la vez, con cuentas de prueba de PayPal sandbox:

1. Registro → onboarding → configurar servicios, horarios y métodos de pago.
2. Reserva pública sin pago online (transferencia/manual) → la cita aparece en Citas y el correo de confirmación llega.
3. Pago completo con PayPal → la cita queda `confirmed`, el pago aparece en Pagos y llega el correo.
4. Depósito (plan Pro): configurar en Facturación → reservar → pagar el depósito → badge "Depósito pagado" en Citas + registro en Pagos con `is_deposit`.
5. Marcar el depósito como reembolsado.
6. Exportar CSV y PDF en Pro (habilitado) y en Basic/trial (bloqueado).
7. Suscripción: iniciar Basic y Pro con los planes nuevos, sincronizar y cancelar.
8. Cancelación de cita por el cliente (`/cancelar`) e historial (`/history`).
9. Límite de empleados: 1 en Basic, 5 en Pro.
10. Casos de error: horario ya ocupado, sesión de pago vencida, pago cancelado en PayPal (`/paypal-cancel`).

## P2 — Decisiones pendientes del dueño

- **Comisión de Agendalo:** porcentaje sobre pagos online, cifra por definir. Para cobrarla automáticamente, PayPal exige una integración de plataforma/marketplace; hay que investigarlo antes de implementar.
- **Cuentas de invitado:** hoy el checkout crea un usuario en `auth.users` por cada email (`src/lib/service-payment.ts`). Quitarlo obliga a hacer nullable `appointments.client_id`.
- **Solapamiento de citas a nivel de base de datos** (exclusion constraint en Postgres).

## P3 — Antes de producción

- Comprar `agendalo.dev`, configurar Cloudflare y hacer el deploy.
- Verificar el dominio en Resend y cambiar `EMAIL_FROM` a `notifications@agendalo.dev`.
- Variables de producción con las keys **live** de PayPal (`PAYPAL_ENV=live`), crear los planes live con el script y crear el webhook para obtener `PAYPAL_WEBHOOK_ID` (necesita la URL pública).
- Secretos de la Edge Function `appointment-reminders` en Supabase (`SITE_URL=https://agendalo.dev`, `EMAIL_FROM`, etc.).

## P4 — Funcionalidad nueva (Módulo 4)

- Cupones de descuento.
- Lista de espera con aviso automático cuando se libera un hueco.
- Inventario ligado a los servicios.

## Diferido

- Recordatorios por SMS con Twilio (el código existe; falta el número y los secretos).
