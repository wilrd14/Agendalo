# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- **Dueños de pequeños negocios de servicios** (belleza, salud, fitness, bienestar y similares) en República Dominicana y LATAM, con 1 a 5 empleados. Usan el dashboard para gestionar servicios, horarios, citas, clientes y pagos, a menudo desde el móvil entre cliente y cliente.
- **Clientes finales de esos negocios**: reservan desde el enlace público del negocio (`/[business]`), normalmente en el teléfono, sin crear cuenta previa, y pagan online o por transferencia.
- Idioma: español.

## Product Purpose
Que un negocio de servicios reciba, gestione y cobre sus reservas online sin complicarse. Éxito: el negocio comparte su enlace, sus clientes reservan solos, y las citas y pagos quedan registrados en un solo lugar.

## Positioning
Agendamiento + cobro pensado para el mercado dominicano: precios de referencia en RD$, cobro por PayPal (en USD, con tasa de conversión configurable por el negocio) o transferencia bancaria local, y depósitos para garantizar citas.

## Operating Context
- Suscripción mensual: Basic y Pro, con 14 días de prueba. Precios de referencia RD$5,000 / RD$10,000; cobrados por PayPal en USD (US$85 / US$170, decidido el 3 nov 2026).
- Pro: hasta 5 empleados, depósitos, reportes CSV/PDF, recordatorios SMS (SMS/Twilio diferido a una versión futura).
- Dominio de producción previsto: `agendalo.dev` (aún no comprado). Deploy previsto en Cloudflare.

## Capabilities and Constraints
- Next.js 16 (App Router) + Supabase + Tailwind v4 + shadcn/ui + TypeScript. Emails con Resend. Pagos con PayPal (sandbox y live).
- Comisión de Agendalo: **un porcentaje sobre los pagos online** (confirmado por el dueño); **cifra aún no definida** y no implementada en código. No prometer "sin comisión" ni ninguna cifra hasta que se defina.
- Abierto: cupones, lista de espera e inventario (tablas existen, sin UI).

## Brand Commitments
- Nombre: **Agendalo**. Tono: cercano, claro, orientado a beneficios, en español.
- El rediseño de noviembre 2026 reemplaza la identidad visual anterior (esmeralda + azul); no hay logo ni assets de marca obligatorios.

## Evidence on Hand
- No hay testimonios, clientes reales, logos de clientes, prensa ni métricas de negocio. No inventarlos.
- No hay fotografía propia del producto ni de negocios clientes.

## Product Principles
- El cliente final reserva en el teléfono en menos de un minuto.
- El dueño ve lo que importa hoy (citas, pagos pendientes) sin buscarlo.
- El dinero es explícito: moneda, monto, depósito y estado siempre visibles.
- Nada que el negocio no haya configurado aparece como si existiera.
