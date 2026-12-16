# Paddle: configuración de la suscripción de Agendalo

Paddle cobra la suscripción Basic/Pro que paga cada negocio. El cobro de citas
a los clientes de cada negocio **sigue con PayPal** (cada negocio cobra en su
propia cuenta PayPal; Paddle no permite cobrar en nombre de terceros).

## Planes (iguales a los de PayPal)

| Plan  | Precio      | Ciclo   | Prueba  | Variable              |
|-------|-------------|---------|---------|-----------------------|
| Basic | 90.00 USD   | mensual | 14 días | `PADDLE_PRICE_BASIC`  |
| Pro   | 180.00 USD  | mensual | 14 días | `PADDLE_PRICE_PRO`    |

Los precios no incluyen impuestos (`tax_mode: external`): donde Paddle cobra
impuesto, se suma en el checkout. En la República Dominicana Paddle no cobra
impuesto. La comisión de Paddle (5% + 0.50 USD por cobro) sale del precio:
Agendalo recibe unos 85.00 USD por Basic y 170.50 USD por Pro.

Producto: **Agendalo**, categoría fiscal `saas`. En Paddle la prueba está en el
precio (`trial_period`), así que un solo precio por plan sirve para el alta.
Los dos precios los crea `scripts/paddle-create-prices.mjs` (idempotente).

## Variables

| Variable                          | Dónde                       | Secreta |
|-----------------------------------|-----------------------------|---------|
| `PADDLE_ENV`                      | `vars` / `.env.local`       | no      |
| `NEXT_PUBLIC_PADDLE_ENV`          | build y `vars`              | no      |
| `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN` | build y `vars`              | no      |
| `PADDLE_PRICE_BASIC`, `PADDLE_PRICE_PRO` | `vars` / `.env.local` | no     |
| `PADDLE_API_KEY`                  | secreto de Cloudflare       | **sí**  |
| `PADDLE_WEBHOOK_SECRET`           | secreto de Cloudflare       | **sí**  |

Si falta `PADDLE_API_KEY` o alguno de los dos precios, el alta usa PayPal
(`paddleEnabled()` en `src/lib/paddle.ts`). `NEXT_PUBLIC_*` se incrustan al
compilar: deben estar en el entorno del build.

## 1. Sandbox (pruebas)

1. Entra a tu cuenta sandbox en https://sandbox-vendors.paddle.com (es
   independiente de la cuenta live; créala solo si no existe). La config
   anterior de producción ya usaba un token `test_2cc7…` y dos precios
   sandbox (`pri_01m9hdbx048z…` y `pri_01m9hdbxc0qy…`): en
   **Catalog → Products** revisa si son 90 y 180 USD/mes, con 14 días de
   prueba e impuesto aparte (*Tax: exclusive*). Si coinciden, usa esos IDs y
   salta el paso 6. Si no (por ejemplo, si son de 85 y 170), archívalos y
   corre el script.
2. **Developer tools → Authentication → API keys**: crea una clave con permiso
   de lectura y escritura en *Products*, *Prices*, *Transactions*,
   *Subscriptions* y *Customers*. Empieza por `pdl_sdbx_`.
3. **Developer tools → Authentication → Client-side tokens**: crea un token
   (empieza por `test_`).
4. **Checkout → Checkout settings**: pon como *Default payment link* la URL
   donde corre la app en pruebas (por ejemplo `http://localhost:3000/onboarding`).
   Sin esto Paddle.js no abre el checkout de una transacción.
5. En `.env.development.local` (o en `.env.local` si ese archivo no apunta a
   producción):
   ```
   PADDLE_ENV=sandbox
   NEXT_PUBLIC_PADDLE_ENV=sandbox
   PADDLE_API_KEY=pdl_sdbx_...
   NEXT_PUBLIC_PADDLE_CLIENT_TOKEN=test_...
   ```
6. Si no tienes precios que coincidan, crea el producto y los precios:
   ```
   node scripts/paddle-create-prices.mjs --env .env.local
   ```
   Copia las dos líneas `PADDLE_PRICE_BASIC=` y `PADDLE_PRICE_PRO=` al mismo
   archivo donde pusiste la clave.
7. (Opcional para probar en local) **Developer tools → Notifications → New destination**.
   La app confirma los pagos consultando la transacción en Paddle, así que el
   alta y Facturación funcionan sin webhook; el webhook mantiene al día las
   renovaciones, cobros fallidos y cancelaciones hechas fuera de la app:
   - URL: `https://<host de pruebas>/api/billing/paddle-webhook`
     (en local, un túnel como `cloudflared tunnel --url http://localhost:3000`).
   - Eventos: `subscription.created`, `subscription.activated`,
     `subscription.trialing`, `subscription.updated`, `subscription.past_due`,
     `subscription.paused`, `subscription.resumed`, `subscription.canceled`.
   - Copia el *secret key* del destino a `PADDLE_WEBHOOK_SECRET`.
8. Prueba un alta con la tarjeta de prueba `4242 4242 4242 4242`, cualquier
   fecha futura y CVC `100`.
9. Aplica la migración `supabase/migrations/20261215120000_paddle_checkout.sql`
   solo en la base local (ver abajo). Nunca con `--linked`, `--db-url` ni
   `supabase db push`, que van a la base remota.

### Probar en tu PC sin tocar producción

`.env.local` puede apuntar a la base de producción. En desarrollo, Next.js lee
primero `.env.development.local` y solo usa `.env.local` para lo que el primero
no define. Así que la prueba local va en `.env.development.local` (no se sube:
`.gitignore` excluye `.env*`).

1. `git checkout feat/paddle-checkout`
2. Si no existe `supabase/config.toml`: `npx supabase init`. Luego
   `npx supabase start`. Al terminar imprime la *API URL*
   (`http://127.0.0.1:54321`), la clave pública y la *service_role* de la base
   local; `npx supabase status` las vuelve a mostrar.
3. `npx supabase migration up` aplica las migraciones pendientes, incluida
   `20261215120000_paddle_checkout.sql`, a la base local (es lo que hace sin
   banderas).
4. Crea `.env.development.local` con, como mínimo:
   ```
   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<clave pública local>
   SUPABASE_SERVICE_ROLE_KEY=<service_role local>
   NEXT_PUBLIC_SITE_URL=http://localhost:3000
   PAYPAL_ENV=sandbox
   PADDLE_ENV=sandbox
   NEXT_PUBLIC_PADDLE_ENV=sandbox
   ```
   Las cuatro de Paddle sandbox (`PADDLE_API_KEY` `pdl_sdbx_…`,
   `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN` `test_…`, `PADDLE_PRICE_BASIC`,
   `PADDLE_PRICE_PRO`) pueden quedarse en `.env.local` si ya están ahí; si no,
   ponlas aquí. Deja `RESEND_API_KEY=` vacío si no quieres correos reales.
5. Antes de registrarte, comprueba:
   - al correr `npm run dev`, la línea *Environments* lista
     `.env.development.local` antes que `.env.local`;
   - el correo de confirmación del registro llega al buzón local de Supabase
     (`http://127.0.0.1:54324`), no a tu correo: si llega a tu correo, la app
     está usando producción y hay que parar;
   - el checkout de Paddle dice *sandbox* / *test mode*.

### Qué probar en sandbox

| Caso | Dónde | Qué debe pasar |
| --- | --- | --- |
| Alta con prueba | `/onboarding` | Checkout de Paddle con 14 días gratis (US$0 hoy). Al pagar, sigue al paso del negocio. En Facturación: «Prueba gratuita hasta…», gestionado por Paddle. |
| Cambiar de plan en prueba | Facturación → «Cambiar a Pro» | Diálogo: «hoy no se cobra nada». Al confirmar, el plan cambia y la prueba sigue igual. |
| Cancelar | Facturación → «Cancelar suscripción» | Queda «Cancelada», con acceso hasta el fin de la prueba o del mes pagado. |
| Reactivar | Tras cancelar → «Reactivar …» | Diálogo «Mantener plan»; se quita la baja programada en Paddle. |
| Cambiar de plan pagado | Con la suscripción ya cobrando | Diálogo con el monto prorrateado que Paddle cobra (o acredita) hoy. Para no esperar 14 días, activa la prueba antes con la API de Paddle (`POST /subscriptions/{id}/activate`). |
| Contratar sin plan | Negocio sin plan, o con plan de PayPal | Checkout de Paddle **sin prueba**: se cobra el primer mes. Al pagar, el plan queda activo y el de PayPal se cancela. |
| Pago sin completar | Cerrar el checkout sin pagar | Facturación muestra «Pago sin completar» con «Retomar el pago» y «Descartar». |

La prueba gratuita es solo para el alta: contratar de nuevo desde Facturación
usa una copia del precio sin `trial_period`, con el mismo producto, monto e
impuesto.

## 2. Live (producción)

Solo cuando el sandbox funcione de punta a punta:

1. En https://vendors.paddle.com completa la verificación del negocio y del
   dominio `agendalo.dev` (Paddle revisa el sitio, los términos, la política
   de privacidad y la de reembolsos antes de activar pagos).
2. Repite los pasos 2, 3, 4 y 7 en la cuenta live (claves `pdl_live_` y `live_`,
   payment link y webhook en `https://agendalo.dev`).
3. `node scripts/paddle-create-prices.mjs --env .env.production --confirm-live`
4. En `wrangler.jsonc` → `vars`, agrega `PADDLE_ENV=live`,
   `NEXT_PUBLIC_PADDLE_ENV=live`, el token `live_...` y los dos `pri_...`.
5. Secretos: `npx wrangler secret put PADDLE_API_KEY` y
   `npx wrangler secret put PADDLE_WEBHOOK_SECRET`.

## Impuestos

Los precios se crean con impuesto aparte (`tax_mode: external`): el cliente
paga 90/180 USD más el impuesto de su país donde Paddle lo cobra (por
ejemplo, 16% en México), y Agendalo recibe lo mismo en todos los países. En
la República Dominicana Paddle no cobra impuesto.

## Revisar si producción tiene una clave cargada

```
npx wrangler secret list
```

Si aparece `PADDLE_API_KEY` y `vars` tiene precios de sandbox, las altas
nuevas en agendalo.dev entran a Paddle de prueba (sin cobro real).
