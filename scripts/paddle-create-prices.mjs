#!/usr/bin/env node
/**
 * Crea (o reutiliza) en Paddle Billing el producto "Agendalo" y los precios
 * de la suscripción Basic y Pro, e imprime los IDs listos para el entorno:
 *
 *   PADDLE_PRICE_BASIC=pri_...
 *   PADDLE_PRICE_PRO=pri_...
 *
 *   Basic: 90 USD/mes, 14 días de prueba
 *   Pro:   180 USD/mes, 14 días de prueba
 *
 * Los precios no incluyen impuestos (`tax_mode: external`): donde Paddle
 * cobra impuesto, se suma en el checkout. En RD no se cobra impuesto.
 *
 * En Paddle la prueba vive en el precio (`trial_period`), así que un solo
 * precio por plan sirve para el alta con prueba. Paddle exige un método de
 * pago para empezar la prueba y cobra el primer mes al terminarla.
 *
 * Es idempotente: busca el producto y los precios por nombre y solo crea lo
 * que falta. Si un precio con el mismo nombre no coincide (monto, moneda,
 * ciclo o prueba), se detiene con error en lugar de reutilizarlo: en Paddle
 * el monto de un precio con suscriptores no se debe cambiar en sitio.
 *
 * Uso:
 *   node scripts/paddle-create-prices.mjs --env .env.local
 *   node scripts/paddle-create-prices.mjs --env .env.production --confirm-live
 *
 * Variables (del entorno o del archivo pasado con --env, que tiene prioridad):
 *   PADDLE_ENV       sandbox | live
 *   PADDLE_API_KEY   nunca se imprime. Necesita permiso de escritura en
 *                    productos y precios.
 *
 * Contra live exige además --confirm-live. Sin dependencias: Node 22+.
 */

import { readFileSync } from "node:fs";

const PRODUCT = {
  name: "Agendalo",
  description: "Agendalo: reservas y agenda en línea para negocios de servicios.",
  tax_category: "saas",
};

const CURRENCY = "USD";
const TRIAL_DAYS = 14;

const PRICES = [
  {
    key: "basic",
    envVar: "PADDLE_PRICE_BASIC",
    name: "Agendalo Basic - 90 USD/mes",
    description: "Plan Basic de Agendalo (mensual, 14 días de prueba)",
    amount: "9000", // centavos
  },
  {
    key: "pro",
    envVar: "PADDLE_PRICE_PRO",
    name: "Agendalo Pro - 180 USD/mes",
    description: "Plan Pro de Agendalo (mensual, 14 días de prueba)",
    amount: "18000",
  },
];

// ── Argumentos y entorno ────────────────────────────────────────────────

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const args = { envFile: null, confirmLive: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--env") {
      args.envFile = argv[++i];
      if (!args.envFile) fail("--env requiere una ruta");
    } else if (a.startsWith("--env=")) {
      args.envFile = a.slice("--env=".length);
    } else if (a === "--confirm-live") {
      args.confirmLive = true;
    } else if (a === "--help" || a === "-h") {
      console.log("Uso: node scripts/paddle-create-prices.mjs [--env <ruta>] [--confirm-live]");
      process.exit(0);
    } else {
      fail(`Argumento desconocido: ${a}`);
    }
  }
  return args;
}

function parseEnvFile(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (err) {
    fail(`No se pudo leer ${path}: ${err.message}`);
  }
  const out = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2];
    const quoted = value.match(/^(["'])(.*)\1$/);
    value = quoted ? quoted[2] : value.replace(/\s+#.*$/, "").trim();
    out[m[1]] = value;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const env = { ...process.env, ...(args.envFile ? parseEnvFile(args.envFile) : {}) };

const rawEnv = (env.PADDLE_ENV || "sandbox").trim().toLowerCase();
if (rawEnv !== "sandbox" && rawEnv !== "live") {
  fail(`PADDLE_ENV inválido: "${rawEnv}" (usa sandbox o live)`);
}
const mode = rawEnv;
if (mode === "live" && !args.confirmLive) {
  fail("PADDLE_ENV es live. Vuelve a ejecutar con --confirm-live para crear precios reales.");
}

const API_KEY = env.PADDLE_API_KEY;
if (!API_KEY) fail("Falta PADDLE_API_KEY");
// Las claves de Paddle llevan el entorno en el prefijo (pdl_sdbx_ / pdl_live_).
if (mode === "sandbox" && API_KEY.startsWith("pdl_live_")) {
  fail("PADDLE_ENV es sandbox pero la clave es de live.");
}
if (mode === "live" && API_KEY.startsWith("pdl_sdbx_")) {
  fail("PADDLE_ENV es live pero la clave es de sandbox.");
}

const BASE = mode === "live" ? "https://api.paddle.com" : "https://sandbox-api.paddle.com";

// ── Cliente Paddle ──────────────────────────────────────────────────────

async function api(method, path, body) {
  const res = await fetch(path.startsWith("http") ? path : `${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    fail(`${method} ${path} → ${res.status} (respuesta no es JSON)`);
  }
  if (!res.ok) {
    const e = data.error ?? {};
    fail(`${method} ${path} → ${res.status} ${e.code ?? ""} ${e.detail ?? ""}`.trim());
  }
  return data;
}

/** Recorre todas las páginas siguiendo `meta.pagination.next`. */
async function listAll(path) {
  const items = [];
  let next = path;
  for (let page = 0; next && page < 50; page++) {
    const data = await api("GET", next);
    items.push(...(data.data ?? []));
    next = data.meta?.pagination?.has_more ? data.meta.pagination.next : null;
  }
  return items;
}

// ── Producto y precios ──────────────────────────────────────────────────

async function ensureProduct() {
  const products = await listAll("/products?status=active&per_page=200");
  const existing = products.find((p) => p.name === PRODUCT.name);
  if (existing) {
    console.error(`Producto reutilizado: ${existing.id} (${PRODUCT.name})`);
    return existing.id;
  }
  const created = (await api("POST", "/products", PRODUCT)).data;
  console.error(`Producto creado: ${created.id} (${PRODUCT.name})`);
  return created.id;
}

function priceBody(productId, price) {
  return {
    product_id: productId,
    name: price.name,
    description: price.description,
    unit_price: { amount: price.amount, currency_code: CURRENCY },
    billing_cycle: { interval: "month", frequency: 1 },
    trial_period: { interval: "day", frequency: TRIAL_DAYS },
    tax_mode: "external",
    quantity: { minimum: 1, maximum: 1 },
    custom_data: { plan: price.key },
  };
}

function matches(existing, price) {
  return (
    existing.unit_price?.amount === price.amount &&
    existing.unit_price?.currency_code === CURRENCY &&
    existing.billing_cycle?.interval === "month" &&
    existing.billing_cycle?.frequency === 1 &&
    existing.trial_period?.interval === "day" &&
    existing.trial_period?.frequency === TRIAL_DAYS &&
    existing.tax_mode === "external"
  );
}

async function ensurePrice(productId, price, existingPrices) {
  const candidates = existingPrices.filter((p) => p.name === price.name);
  const match = candidates.find((p) => p.status === "active") ?? candidates[0];
  if (match) {
    if (!matches(match, price)) {
      fail(
        `El precio existente "${price.name}" (${match.id}) no coincide con lo esperado ` +
          `(${Number(price.amount) / 100} ${CURRENCY}/mes, ${TRIAL_DAYS} días de prueba, impuesto aparte). ` +
          "Archívalo o renómbralo en Paddle y vuelve a ejecutar."
      );
    }
    if (match.status !== "active") {
      await api("PATCH", `/prices/${match.id}`, { status: "active" });
      console.error(`Precio reactivado: ${match.id} (${price.name})`);
    } else {
      console.error(`Precio reutilizado: ${match.id} (${price.name})`);
    }
    return match.id;
  }
  const created = (await api("POST", "/prices", priceBody(productId, price))).data;
  console.error(`Precio creado: ${created.id} (${price.name})`);
  return created.id;
}

async function main() {
  console.error(`Paddle ${mode} (${BASE})`);
  const productId = await ensureProduct();
  const existingPrices = await listAll(
    `/prices?product_id=${encodeURIComponent(productId)}&status=active,archived&per_page=200`
  );
  const lines = [];
  for (const price of PRICES) {
    lines.push(`${price.envVar}=${await ensurePrice(productId, price, existingPrices)}`);
  }
  // Solo los IDs van a stdout, para poder redirigirlos o copiarlos tal cual.
  console.log(lines.join("\n"));
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
