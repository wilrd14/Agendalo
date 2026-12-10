#!/usr/bin/env node
/**
 * Crea (o reutiliza) en PayPal el producto "Agendalo" y los planes de
 * suscripción Basic y Pro, e imprime los IDs listos para pegar en el entorno:
 *
 *   PAYPAL_PLAN_BASIC_ID=P-...
 *   PAYPAL_PLAN_PRO_ID=P-...
 *
 * Es idempotente: busca el producto y los planes por nombre y solo crea lo que
 * falta. El nombre de cada plan incluye el precio, porque en PayPal el precio
 * de un plan no se cambia en sitio: si algún día cambia el precio, se edita
 * aquí y el script crea planes nuevos sin tocar los anteriores (que siguen
 * cobrando a sus suscriptores). Si un plan con el mismo nombre tiene otro
 * precio, se detiene con error en lugar de reutilizarlo en silencio.
 *
 * Uso:
 *   node scripts/paypal-create-plans.mjs --env .env.local
 *   node scripts/paypal-create-plans.mjs --env .env.production --confirm-live
 *
 * Variables (del entorno o del archivo pasado con --env, que tiene prioridad):
 *   PAYPAL_ENV                    sandbox | live (también acepta "production")
 *   NEXT_PUBLIC_PAYPAL_CLIENT_ID
 *   PAYPAL_CLIENT_SECRET          nunca se imprime
 *
 * Contra live exige además --confirm-live, para evitar crear planes reales por
 * accidente. Sin dependencias: requiere Node 22+ (fetch nativo).
 *
 * Usa --trial para crear versiones de alta con 14 días gratis.
 * Sin --trial, se conservan los planes normales para facturación.
 */

import { readFileSync } from "node:fs";

const PRODUCT = {
  name: "Agendalo",
  description: "Agendalo: reservas y agenda en línea para negocios de servicios.",
  type: "SERVICE",
  category: "SOFTWARE",
};

const CURRENCY = "USD";

const PLANS = [
  {
    key: "basic",
    envVar: "PAYPAL_PLAN_BASIC_ID",
    name: "Agendalo Basic - 85 USD/mes",
    legacyName: "Agendalo Basic",
    description: "Plan Basic de Agendalo (mensual)",
    price: "85.00",
  },
  {
    key: "pro",
    envVar: "PAYPAL_PLAN_PRO_ID",
    name: "Agendalo Pro - 170 USD/mes",
    legacyName: "Agendalo Pro",
    description: "Plan Pro de Agendalo (mensual)",
    price: "170.00",
  },
];

// ── Argumentos y entorno ────────────────────────────────────────────────

function parseArgs(argv) {
  const args = { envFile: null, confirmLive: false, trial: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--env") {
      args.envFile = argv[++i];
      if (!args.envFile) fail("--env requiere una ruta");
    } else if (a.startsWith("--env=")) {
      args.envFile = a.slice("--env=".length);
    } else if (a === "--trial") {
      args.trial = true;
    } else if (a === "--confirm-live") {
      args.confirmLive = true;
    } else if (a === "--help" || a === "-h") {
      console.log(
        "Uso: node scripts/paypal-create-plans.mjs [--env <ruta>] [--trial] [--confirm-live]"
      );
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
    if (quoted) {
      value = quoted[2];
    } else {
      value = value.replace(/\s+#.*$/, "").trim();
    }
    out[m[1]] = value;
  }
  return out;
}

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

const args = parseArgs(process.argv.slice(2));
const env = { ...process.env, ...(args.envFile ? parseEnvFile(args.envFile) : {}) };

const rawEnv = (env.PAYPAL_ENV || "sandbox").trim().toLowerCase();
let mode;
if (rawEnv === "sandbox") mode = "sandbox";
else if (rawEnv === "live" || rawEnv === "production") mode = "live";
else fail(`PAYPAL_ENV inválido: "${rawEnv}" (usa sandbox o live)`);

if (mode === "live" && !args.confirmLive) {
  fail("PAYPAL_ENV es live. Vuelve a ejecutar con --confirm-live para crear planes reales.");
}

const CLIENT_ID = env.NEXT_PUBLIC_PAYPAL_CLIENT_ID;
const CLIENT_SECRET = env.PAYPAL_CLIENT_SECRET;
if (!CLIENT_ID) fail("Falta NEXT_PUBLIC_PAYPAL_CLIENT_ID");
if (!CLIENT_SECRET) fail("Falta PAYPAL_CLIENT_SECRET");

const BASE =
  mode === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";

// ── Cliente PayPal ──────────────────────────────────────────────────────

let accessToken = null;

async function getToken() {
  if (accessToken) return accessToken;
  const auth = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64");
  const res = await fetch(`${BASE}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) {
    // No se incluye el cuerpo completo para no arriesgar filtrar credenciales.
    fail(`Autenticación con PayPal falló (${res.status}). Revisa client id/secret y PAYPAL_ENV.`);
  }
  accessToken = (await res.json()).access_token;
  return accessToken;
}

async function api(method, path, body, requestId) {
  const headers = {
    Authorization: `Bearer ${await getToken()}`,
    "Content-Type": "application/json",
    Accept: "application/json",
    Prefer: "return=representation",
  };
  if (requestId) headers["PayPal-Request-Id"] = requestId;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    fail(`${method} ${path} → ${res.status} ${JSON.stringify(data)}`);
  }
  return data;
}

async function listAll(path, field) {
  const items = [];
  for (let page = 1; page <= 50; page++) {
    const sep = path.includes("?") ? "&" : "?";
    const data = await api("GET", `${path}${sep}page_size=20&page=${page}&total_required=true`);
    const batch = data[field] ?? [];
    items.push(...batch);
    const totalPages = data.total_pages ?? 1;
    if (batch.length === 0 || page >= totalPages) break;
  }
  return items;
}

// ── Producto y planes ───────────────────────────────────────────────────

async function ensureProduct() {
  const products = await listAll("/v1/catalogs/products", "products");
  const existing = products.find((p) => p.name === PRODUCT.name);
  if (existing) {
    console.error(`Producto reutilizado: ${existing.id} (${PRODUCT.name})`);
    return existing.id;
  }
  const created = await api(
    "POST",
    "/v1/catalogs/products",
    PRODUCT,
    `agendalo-product-${mode}`
  );
  console.error(`Producto creado: ${created.id} (${PRODUCT.name})`);
  return created.id;
}

function planBody(productId, plan) {
  return {
    product_id: productId,
    name: plan.name,
    description: plan.description,
    status: "ACTIVE",
    billing_cycles: [
      ...(args.trial ? [{
        frequency: { interval_unit: "DAY", interval_count: 14 },
        tenure_type: "TRIAL", sequence: 1, total_cycles: 1,
      }] : []),
      {
        frequency: { interval_unit: "MONTH", interval_count: 1 },
        tenure_type: "REGULAR",
        sequence: args.trial ? 2 : 1,
        total_cycles: 0, // indefinido hasta que se cancele
        pricing_scheme: {
          fixed_price: { value: plan.price, currency_code: CURRENCY },
        },
      },
    ],
    payment_preferences: {
      auto_bill_outstanding: true,
      setup_fee: { value: "0", currency_code: CURRENCY },
      setup_fee_failure_action: "CONTINUE",
      payment_failure_threshold: 3,
    },
  };
}

function regularPrice(planDetail) {
  const cycle = (planDetail.billing_cycles ?? []).find((c) => c.tenure_type === "REGULAR");
  const price = cycle?.pricing_scheme?.fixed_price;
  return price ? { value: Number(price.value), currency: price.currency_code } : null;
}

async function ensurePlan(productId, plan, existingPlans) {
  const legacy = existingPlans.filter(
    (p) => p.name === plan.legacyName && p.status === "ACTIVE"
  );
  for (const p of legacy) {
    console.error(
      `Aviso: existe el plan anterior "${p.name}" (${p.id}); no se modifica. ` +
        "Desactívalo en PayPal cuando ya no tenga suscriptores."
    );
  }

  const candidates = existingPlans.filter((p) => p.name === plan.name);
  const match =
    candidates.find((p) => p.status === "ACTIVE") ??
    candidates.find((p) => p.status === "INACTIVE");

  if (match) {
    const detail = await api("GET", `/v1/billing/plans/${match.id}`);
    const price = regularPrice(detail);
    const trials = (detail.billing_cycles ?? []).filter((c) => c.tenure_type === "TRIAL");
    const validTrial = trials.length === 1 && trials[0].frequency?.interval_unit === "DAY" &&
      trials[0].frequency?.interval_count === 14 && trials[0].total_cycles === 1 &&
      Number(trials[0].pricing_scheme?.fixed_price?.value ?? 0) === 0;
    if (
      !price ||
      price.currency !== CURRENCY ||
      price.value !== Number(plan.price) ||
      (args.trial ? !validTrial : trials.length !== 0) ||
      Number(detail.payment_preferences?.setup_fee?.value ?? 0) !== 0
    ) {
      fail(
        `El plan existente "${plan.name}" (${match.id}) no coincide con lo esperado ` +
          `(${plan.price} ${CURRENCY}/mes, trial esperado=${args.trial}). Desactívalo o renómbralo en PayPal y vuelve a ejecutar.`
      );
    }
    if (detail.status !== "ACTIVE") {
      await api("POST", `/v1/billing/plans/${match.id}/activate`);
      console.error(`Plan reactivado: ${match.id} (${plan.name})`);
    } else {
      console.error(`Plan reutilizado: ${match.id} (${plan.name})`);
    }
    return match.id;
  }

  const created = await api(
    "POST",
    "/v1/billing/plans",
    planBody(productId, plan),
    `agendalo-plan-${plan.key}-${mode}-${plan.price}${args.trial ? "-trial14" : ""}`
  );
  console.error(`Plan creado: ${created.id} (${plan.name}, ${plan.price} ${CURRENCY}/mes)`);
  return created.id;
}

async function main() {
  console.error(`PayPal ${mode} (${BASE})`);
  const productId = await ensureProduct();
  const existingPlans = await listAll(
    `/v1/billing/plans?product_id=${encodeURIComponent(productId)}`,
    "plans"
  );
  const lines = [];
  for (const regular of PLANS) {
    const plan = args.trial ? { ...regular, name: `${regular.name} - prueba 14 dias`,
      envVar: `PAYPAL_TRIAL_${regular.key.toUpperCase()}_ID` } : regular;
    const id = await ensurePlan(productId, plan, existingPlans);
    lines.push(`${plan.envVar}=${id}`);
  }
  // Solo los IDs van a stdout, para poder redirigirlos o copiarlos tal cual.
  console.log(lines.join("\n"));
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
