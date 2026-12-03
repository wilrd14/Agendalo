# 📅 Agendalo

**Sistema de reservas en línea (SaaS) para negocios de servicios en República Dominicana y Latinoamérica.**

Agendalo le da a cada negocio (barberías, salones de belleza, consultorios, estudios de fitness, etc.) su propia página pública donde los clientes reservan citas en pocos pasos, y un panel de administración para gestionar servicios, horarios, empleados, citas, clientes y pagos desde un solo lugar.

<!-- 📸 Agrega aquí 2–3 capturas: página pública de reserva, dashboard y vista de citas -->
<!-- ![Página de reserva](docs/screenshots/booking.png) -->
<!-- ![Dashboard](docs/screenshots/dashboard.png) -->

> 🔗 **Demo:** _próximamente_ · 📄 [PRD](PRD-Agendalo.md) · 📝 [Changelog](CHANGELOG-Agendalo.md)

---

## 🎯 El problema que resuelve

Muchos negocios de servicios todavía agendan por WhatsApp, llamadas o una libreta: se pierden citas, hay clientes que no se presentan y no existe un registro claro de ingresos. Agendalo automatiza ese proceso:

- El cliente **reserva solo, 24/7**, viendo únicamente los horarios disponibles.
- El negocio recibe la cita **confirmada y organizada** en su calendario.
- Los **recordatorios automáticos** y los **depósitos de garantía** reducen las ausencias (no-shows).
- Todos los **pagos quedan registrados** y se pueden exportar en reportes.

---

## ✨ Funcionalidades

### Para los clientes del negocio
- **Página pública por negocio** (`/[negocio]`) con logo, servicios, precios y duración.
- **Reserva guiada en pasos:** servicio → fecha → hora disponible → datos del cliente.
- Generación automática de horarios disponibles según la agenda del negocio, **sin solapamientos**.
- **Pago en línea con PayPal** o datos para transferencia bancaria.
- **Correo de confirmación** y enlace para cancelar la cita.

### Para el negocio (dashboard)
- **Onboarding** del negocio en 3 pasos.
- **Resumen del día**, citas próximas y métricas rápidas.
- **Servicios:** crear, editar y desactivar servicios con imagen, precio y duración.
- **Citas:** confirmar, cancelar, reprogramar y registrar pagos manuales.
- **Calendario**, **clientes** e **historial**.
- **Pagos:** historial con filtros y búsqueda, métricas de ingresos y exportación a **CSV y PDF**.
- **Configuración:** horarios, datos del negocio, métodos de pago y tasa de conversión DOP → USD.

### Plan Pro
- **Multi-empleado:** gestión del equipo con especialidad y límite por plan (Basic: 1, Pro: 5).
- **Depósitos de garantía:** el negocio exige un porcentaje o monto fijo al reservar, cobrado vía PayPal.
- **Reportes financieros** exportables.

### Suscripciones
- Planes **Basic** y **Pro** con cobro recurrente mediante **suscripciones de PayPal**.
- Prueba gratuita de 14 días.

---

## 🛠️ Stack técnico

| Capa | Tecnología |
|---|---|
| Framework | [Next.js 16](https://nextjs.org) (App Router, Turbopack) + React 19 |
| Lenguaje | TypeScript |
| Estilos / UI | Tailwind CSS 4 · shadcn/ui · lucide-react |
| Backend | Supabase: PostgreSQL, Auth, Storage, Edge Functions, `pg_cron` |
| Seguridad de datos | Row Level Security (RLS) multi-tenant |
| Pagos | PayPal (Orders v2 + Subscriptions + Webhooks) |
| Correos | [Resend](https://resend.com) |
| Validación | Zod |
| Reportes | jsPDF + jspdf-autotable |
| Testing | Vitest · React Testing Library · jsdom |

---

## 🧱 Arquitectura

```
src/
├── app/
│   ├── (auth)/         # Login, registro, recuperación de contraseña
│   ├── (dashboard)/    # Panel del negocio: overview, citas, servicios, pagos, etc.
│   ├── (public)/       # Página pública del negocio y flujo de reserva
│   └── api/            # Pagos PayPal, billing, emails, subida de imágenes
├── components/         # UI (shadcn) y componentes por dominio (booking, settings, payments…)
├── lib/                # Lógica pura y clientes: supabase, paypal, moneda, pagos, storage
├── types/              # Tipos de la base de datos
└── proxy.ts            # Protección de rutas y sesión (Next.js 16)

supabase/
├── migrations/         # Esquema versionado (18 migraciones SQL)
└── functions/
    └── appointment-reminders/   # Edge Function de recordatorios (ejecutada por pg_cron)
```

**Decisiones clave:**
- **Multi-tenant con RLS:** cada negocio solo puede leer y modificar sus propios datos, aplicado a nivel de base de datos, no solo en el frontend.
- **Montos calculados en el servidor:** los precios y depósitos se recalculan server-side contra la base de datos; el navegador nunca decide cuánto se cobra.
- **Conversión DOP → USD:** PayPal no admite pesos dominicanos, así que los pagos en línea se cobran en USD con una tasa configurable por negocio.

---

## 🔒 Seguridad

El módulo de pagos pasó por una revisión de QA y pentest, y se corrigieron vulnerabilidades reales antes de darlo por terminado:

- Políticas RLS que permitían a un negocio **activarse el plan Pro sin pagar**.
- Montos de depósito que se podían **manipular desde el navegador**.
- Webhook de PayPal **sin verificación de firma**; ahora se valida contra la API de PayPal y falla cerrado.
- Rutas de correo abiertas con riesgo de **inyección HTML**: se añadió escapado, secreto interno y rate limiting.
- Datos bancarios de los negocios **expuestos por una política de lectura pública**.

El detalle completo está en el [Changelog](CHANGELOG-Agendalo.md).

---

## 🧪 Testing

```bash
npm test               # corre la suite (Vitest)
npm run test:coverage  # reporte de cobertura
```

Cubre la conversión de moneda y generación de horarios, el cliente de PayPal (idempotencia y manejo de errores), la finalización de pagos, el flujo de reserva y la configuración de métodos de pago, además de casos de expiración y solapamiento de citas.

---

## 🚀 Cómo correrlo localmente

**Requisitos:** Node.js 20+, una cuenta de [Supabase](https://supabase.com) y credenciales sandbox de [PayPal Developer](https://developer.paypal.com).

```bash
# 1. Clonar e instalar
git clone https://github.com/wilrd14/Agendalo.git
cd Agendalo
npm install

# 2. Variables de entorno
cp .env.example .env.local
# completa .env.local con tus propias credenciales

# 3. Base de datos: aplica las migraciones en tu proyecto de Supabase
npx supabase link --project-ref <tu-project-ref>
npx supabase db push

# 4. Levantar el servidor de desarrollo
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000).

| Script | Descripción |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Build de producción |
| `npm run lint` | ESLint |
| `npm test` | Tests con Vitest |

### Planes de suscripción de PayPal

Las suscripciones necesitan `PAYPAL_PLAN_BASIC_ID` y `PAYPAL_PLAN_PRO_ID`. El script `scripts/paypal-create-plans.mjs` (Node 22+, sin dependencias) crea en PayPal el producto **Agendalo** y los planes **Basic (85 USD/mes)** y **Pro (170 USD/mes)**, y luego imprime las dos líneas para pegar en el entorno. Es idempotente: si el producto o los planes ya existen (busca por nombre), los reutiliza.

```bash
# Sandbox (usa PAYPAL_ENV, NEXT_PUBLIC_PAYPAL_CLIENT_ID y PAYPAL_CLIENT_SECRET del archivo)
node scripts/paypal-create-plans.mjs --env .env.local

# Live: con un archivo que tenga PAYPAL_ENV=live y las credenciales live.
# Pide --confirm-live para no crear planes reales por accidente.
node scripts/paypal-create-plans.mjs --env .env.production --confirm-live
```

Copia `PAYPAL_PLAN_BASIC_ID=...` y `PAYPAL_PLAN_PRO_ID=...` en `.env.local` o en las variables de entorno del hosting. Los IDs de sandbox y de live son distintos. El secret nunca se imprime.

- **Moneda:** USD, porque PayPal no admite suscripciones en DOP.
- **Prueba gratuita:** los planes no traen ciclo de prueba. La app ya da 14 días gratis desde que se crea el negocio (`TRIAL_DAYS` en `src/lib/plans.ts`), y la suscripción empieza a cobrar cuando el negocio se suscribe.
- **Cambio de precio:** en PayPal no se puede cambiar el precio de un plan existente desde este script. Edita el precio en el script y vuelve a correrlo: el nombre del plan incluye el precio, así que se crean planes nuevos y los anteriores no se tocan. Desactiva los anteriores en PayPal cuando ya no tengan suscriptores.

> ⚠️ Nunca subas `.env.local` al repositorio. Las claves `SUPABASE_SERVICE_ROLE_KEY`, `PAYPAL_CLIENT_SECRET` y `RESEND_API_KEY` solo deben existir en el servidor.

---

## 🗺️ Roadmap

- [x] Reservas públicas, dashboard, correos y recordatorios
- [x] Suscripciones Basic / Pro con PayPal
- [x] Pagos por servicio y depósitos de garantía
- [x] Multi-empleado
- [x] Reportes CSV / PDF
- [ ] Recordatorios por SMS (Twilio), en progreso
- [ ] Lista de espera inteligente
- [ ] Control de inventario por servicio
- [ ] Cupones de descuento
- [ ] Integración con Google Calendar
- [ ] Despliegue en producción

---

## 👤 Autor

**Williams Villavizar**: desarrollador web · Santo Domingo, República Dominicana

[Portafolio](https://wilrd14.dev) · [GitHub](https://github.com/wilrd14) · [LinkedIn](https://www.linkedin.com/in/williams-rafael)

### Registro, cobros y cierre de cuenta

- El registro de negocio requiere confirmación de correo. En Supabase Auth habilita la confirmación y añade la ruta de retorno /auth/confirm del dominio de cada entorno a la lista de redirecciones permitidas. Si usas una plantilla SSR con TokenHash, envíalo a esa ruta como token_hash y type=email.
- Aplica las migraciones 0027 y 0028 en un entorno de prueba antes de probar el flujo. El registro elige Basic (hasta un empleado) o Pro (hasta cinco), crea servicios y permite configurar la transferencia. El paso de correo PayPal solo aparece en Pro. Las transferencias y ese correo son opcionales; pueden añadirse más tarde.
- El plan elegido se conserva para activarlo en Facturación. Elegirlo no cobra ni habilita Pro: los cobros de citas por PayPal requieren un Pro vigente y la cuenta PayPal del negocio.
- Para probar el cierre de cuenta, usa una cuenta de prueba y PayPal Sandbox. En Configuración, o desde el registro si aún no existe negocio, el botón de cierre exige contraseña y confirmación antes de cancelar las suscripciones y borrar la cuenta.

### Pagos de citas en revisión

- Aplica la migración `0029_paypal_booking_confirmation` antes de desplegar el código que confirma citas.
- En la app de **PayPal Sandbox**, registra el evento `PAYMENT.CAPTURE.COMPLETED` en el webhook HTTPS del entorno de pruebas (`/api/billing/webhook`). Configura `PAYPAL_WEBHOOK_ID` con el ID del webhook de esa misma app y conserva los eventos de suscripción existentes. No reutilices credenciales ni IDs de producción.
- Una captura pendiente no confirma la cita. Si PayPal confirma el pago más tarde, la cita y el pago se registran juntos; los avisos repetidos no crean duplicados. Si el horario ya no está disponible, el caso requiere conciliación manual (no se vuelve a cobrar ni se devuelve dinero automáticamente).

### Cierre de cuenta y aprobación de suscripciones

- Las altas nuevas de PayPal usan `CONTINUE`: aprobar en PayPal no inicia el cobro. En Facturación, el titular selecciona **Activar y empezar a pagar**.
- La activación en servidor usa el mismo bloqueo que el cierre de cuenta. No se puede activar un intento abandonado o descartado, ni el de una cuenta eliminada.
- Los checkouts antiguos conservan su comportamiento hasta que PayPal confirme que fueron cancelados o vencieron; no se marcan retroactivamente como seguros.
- Aplicar `0029_paypal_booking_confirmation` y luego `0030_subscription_activation_gate` antes de desplegar esta versión. Las migraciones no deben aplicarse por primera vez directamente en producción sin revisarlas en el entorno de pruebas.

### Prueba de 14 días en el registro

1. Aprobar en PayPal no activa el plan ni hace un cargo. Al terminar el alta, la persona inicia la prueba. La integración valida el plan de $0 y protege un mínimo de 14 días contados hasta el primer cobro, teniendo en cuenta el corte horario de PayPal.
2. Conserva los IDs habituales para cambios de plan. Genera los dos IDs de prueba con `node scripts/paypal-create-plans.mjs --env .env.local --trial` y configura `PAYPAL_TRIAL_BASIC_ID` / `PAYPAL_TRIAL_PRO_ID` en el entorno correspondiente. No reutilices IDs de Sandbox en producción.
3. Aplica `0031_paypal_signup_trial` después de `0030` y antes de desplegar esta versión. Despliega también la Edge Function `appointment-reminders` actualizada. Asegura que su cron protegido se ejecute diariamente (preferible cada hora si se quiere reintentar antes del vencimiento); confirma `RESEND_API_KEY`, `EMAIL_FROM`, `SITE_URL` y `CRON_SECRET`. No envíes pruebas a correo real.
4. Verifica en Sandbox: correo confirmado, bloqueo sin aprobación, activación de ambos planes, fecha del primer cobro, dos recordatorios sin duplicados, cancelación antes del cobro y acceso hasta el fin de la prueba. El fin de la prueba no borra servicios ni citas.
