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
5. En `.env.local`:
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
   Copia las dos líneas `PADDLE_PRICE_BASIC=` y `PADDLE_PRICE_PRO=` a `.env.local`.
7. **Developer tools → Notifications → New destination**:
   - URL: `https://<host de pruebas>/api/billing/paddle-webhook`
     (en local, un túnel como `cloudflared tunnel --url http://localhost:3000`).
   - Eventos: `subscription.created`, `subscription.activated`,
     `subscription.trialing`, `subscription.updated`, `subscription.past_due`,
     `subscription.paused`, `subscription.resumed`, `subscription.canceled`.
   - Copia el *secret key* del destino a `PADDLE_WEBHOOK_SECRET`.
8. Prueba un alta con la tarjeta de prueba `4242 4242 4242 4242`, cualquier
   fecha futura y CVC `100`.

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
