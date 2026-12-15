# Despliegue en Cloudflare (agendalo.dev)

La app corre como Worker con el adaptador OpenNext (`@opennextjs/cloudflare`). Config en `wrangler.jsonc` y `open-next.config.ts`.

## Desplegar
1. Variables `NEXT_PUBLIC_*` y `PAYPAL_ENV=live` en el entorno del build (se incrustan al compilar; los mismos valores están en `vars` de `wrangler.jsonc`).
2. `npx opennextjs-cloudflare build && npx opennextjs-cloudflare deploy` (o `npm run deploy`).
3. Los dominios `agendalo.dev` y `www.agendalo.dev` son *custom domains* del Worker; `www` redirige (308) al apex desde `next.config.ts`.

## Secretos (solo en Cloudflare, nunca en git)
`SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `PAYPAL_CLIENT_SECRET`, `DIVISA_API_KEY`, `EMAIL_INTERNAL_SECRET`.
Con Paddle activo, también `PADDLE_API_KEY` y `PADDLE_WEBHOOK_SECRET` (ver `docs/PADDLE-SETUP.md`).
Se suben con `npx wrangler secret bulk` (JSON por stdin) o `npx wrangler secret put NOMBRE`.
Otros valores no secretos (IDs de planes y del webhook de PayPal) van en `vars` de `wrangler.jsonc`.

## Límites a vigilar
- El Worker pesa ~3.0 MiB comprimido: el plan gratuito permite 3 MiB, el de pago 10 MiB. Si crece, pasar a Workers Paid.
- En Windows el build funciona; ante problemas usar WSL o CI.

## SEO
`/robots.txt`, `/sitemap.xml` (incluye los negocios con servicios activos), `/manifest.webmanifest`, `/opengraph-image` y JSON-LD en la portada se generan desde `src/app/`.
