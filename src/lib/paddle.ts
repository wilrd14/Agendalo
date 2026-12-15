/** Cliente mínimo de Paddle Billing: llamadas a la API y verificación de webhooks. */

const base = () =>
  process.env.PADDLE_ENV === "live" ? "https://api.paddle.com" : "https://sandbox-api.paddle.com";

export async function paddleFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${base()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${process.env.PADDLE_API_KEY}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
    throw new PaddleError(res.status, path, body?.error?.code ?? null);
  }
  return ((await res.json()) as { data: T }).data;
}

/** Error de la API de Paddle con su código (p. ej. `subscription_locked_renewal`). */
export class PaddleError extends Error {
  constructor(readonly status: number, path: string, readonly code: string | null) {
    super(`Paddle ${status} ${path}${code ? ` (${code})` : ""}`);
  }
}

export const PADDLE_PRICES = {
  basic: process.env.PADDLE_PRICE_BASIC,
  pro: process.env.PADDLE_PRICE_PRO,
};

/** Paddle se usa solo si hay clave y los dos precios; si no, queda PayPal. */
export const paddleEnabled = () =>
  Boolean(process.env.PADDLE_API_KEY && PADDLE_PRICES.basic && PADDLE_PRICES.pro);

export type PaddlePlan = "basic" | "pro";

/** Lo que Agendalo guarda en `custom_data`; pasa de la transacción a la suscripción. */
export interface PaddleCustomData {
  owner_id?: string;
  business_id?: string;
  plan?: string;
}

/** Transacción de la prueba; `custom_data` pasa a la suscripción y llega por webhook. */
export function createPaddleTrialTransaction(plan: PaddlePlan, ownerId: string) {
  return paddleFetch<{ id: string }>("/transactions", {
    method: "POST",
    body: JSON.stringify({
      items: [{ price_id: PADDLE_PRICES[plan], quantity: 1 }],
      custom_data: { owner_id: ownerId, plan },
    }),
  });
}

interface PaddlePrice {
  id: string;
  product_id: string;
  name?: string | null;
  description: string;
  unit_price: { amount: string; currency_code: string };
  billing_cycle: { interval: string; frequency: number } | null;
  tax_mode?: string;
}

/**
 * Transacción para contratar desde Facturación (negocio ya creado). La prueba
 * de 14 días vive en el precio de catálogo y es solo para el alta, así que se
 * usa una copia del mismo precio (producto, monto, ciclo e impuesto) sin
 * `trial_period`: el primer mes se cobra al pagar.
 */
export async function createPaddleCheckoutTransaction(
  plan: PaddlePlan,
  ids: { ownerId: string; businessId: string }
) {
  const price = await paddleFetch<PaddlePrice>(`/prices/${PADDLE_PRICES[plan]}`);
  if (!price.billing_cycle) throw new Error(`El precio de ${plan} en Paddle no es recurrente`);
  return paddleFetch<{ id: string }>("/transactions", {
    method: "POST",
    body: JSON.stringify({
      items: [
        {
          quantity: 1,
          price: {
            product_id: price.product_id,
            name: price.name ?? undefined,
            description: price.description,
            unit_price: price.unit_price,
            billing_cycle: price.billing_cycle,
            tax_mode: price.tax_mode ?? "account_setting",
          },
        },
      ],
      custom_data: { owner_id: ids.ownerId, business_id: ids.businessId, plan },
    }),
  });
}

export interface PaddleTransaction {
  id: string;
  status: "draft" | "ready" | "billed" | "paid" | "completed" | "canceled" | "past_due";
  subscription_id?: string | null;
  custom_data?: PaddleCustomData | null;
}

export const getPaddleTransaction = (id: string) =>
  paddleFetch<PaddleTransaction>(`/transactions/${id}`);

/**
 * Anula un checkout sin pagar (solo `draft`/`ready`). Devuelve true si quedó
 * anulado; false si ya se pagó o Paddle no respondió.
 */
export async function cancelPaddleTransaction(id: string): Promise<boolean> {
  try {
    await paddleFetch(`/transactions/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "canceled" }),
    });
    return true;
  } catch {
    const txn = await getPaddleTransaction(id).catch(() => null);
    return txn?.status === "canceled";
  }
}

export interface PaddleSubscription {
  id: string;
  status: "active" | "trialing" | "past_due" | "paused" | "canceled";
  custom_data?: PaddleCustomData | null;
  next_billed_at?: string | null;
  canceled_at?: string | null;
  scheduled_change?: { action: string; effective_at: string } | null;
  current_billing_period?: { ends_at: string } | null;
  items?: { price?: { id: string } | null; trial_dates?: { ends_at: string } | null }[];
  management_urls?: { update_payment_method?: string | null; cancel?: string | null } | null;
}

export const getPaddleSubscription = (id: string) =>
  paddleFetch<PaddleSubscription>(`/subscriptions/${id}`);

/**
 * Plan de una suscripción de Paddle: por el precio de catálogo si coincide,
 * si no por `custom_data.plan` (las altas desde Facturación usan una copia
 * del precio con otro id).
 */
export function paddlePlanOf(s: PaddleSubscription): PaddlePlan | null {
  const priceId = s.items?.[0]?.price?.id;
  if (priceId && priceId === PADDLE_PRICES.basic) return "basic";
  if (priceId && priceId === PADDLE_PRICES.pro) return "pro";
  const plan = s.custom_data?.plan;
  return plan === "basic" || plan === "pro" ? plan : null;
}

export type PaddleCheckoutResult =
  | { state: "paid"; subscription: PaddleSubscription }
  | { state: "pending" }
  | { state: "failed" };

/**
 * Confirma en Paddle un checkout de Agendalo: la transacción debe ser de este
 * dueño (y negocio, si se indica) y plan, estar pagada y tener suscripción.
 * Nunca se confía en lo que diga el navegador.
 */
export async function confirmPaddleTransaction(
  transactionId: string,
  expected: { ownerId: string; plan: PaddlePlan; businessId?: string }
): Promise<PaddleCheckoutResult> {
  const txn = await getPaddleTransaction(transactionId);
  const data = txn.custom_data ?? {};
  if (
    data.owner_id !== expected.ownerId ||
    data.plan !== expected.plan ||
    (expected.businessId !== undefined && data.business_id !== expected.businessId)
  ) {
    return { state: "failed" };
  }
  if (txn.status === "canceled") return { state: "failed" };
  if ((txn.status !== "paid" && txn.status !== "completed") || !txn.subscription_id) {
    return { state: "pending" };
  }
  const subscription = await getPaddleSubscription(txn.subscription_id);
  if (subscription.custom_data?.owner_id !== expected.ownerId) return { state: "failed" };
  return { state: "paid", subscription };
}

/** Qué hará un cambio de plan sobre una suscripción de Paddle que sigue vigente. */
export type PaddlePlanChange = "reactivate" | "trial_change" | "change";

export function paddlePlanChangeKind(s: PaddleSubscription, plan: PaddlePlan): PaddlePlanChange | null {
  const samePlan = paddlePlanOf(s) === plan;
  const scheduledCancel = s.scheduled_change?.action === "cancel";
  if (samePlan) return scheduledCancel ? "reactivate" : null;
  return s.status === "trialing" ? "trial_change" : "change";
}

function planChangeBody(s: PaddleSubscription, plan: PaddlePlan) {
  const body: Record<string, unknown> = {};
  // Quitar una baja programada es la única forma de «reactivar» en Paddle.
  if (s.scheduled_change?.action === "cancel") body.scheduled_change = null;
  if (paddlePlanOf(s) !== plan) {
    body.items = [{ price_id: PADDLE_PRICES[plan], quantity: 1 }];
    // En prueba Paddle solo acepta `do_not_bill`; con el plan pagado se cobra
    // (o se acredita) la diferencia prorrateada en el momento.
    body.proration_billing_mode = s.status === "trialing" ? "do_not_bill" : "prorated_immediately";
    body.custom_data = { ...(s.custom_data ?? {}), plan };
  }
  return body;
}

export interface PaddleChargePreview {
  action: "charge" | "credit" | "none";
  /** En centavos, como lo da Paddle. */
  amount: string | null;
  currency: string | null;
}

/** Lo que Paddle cobraría o acreditaría hoy con el cambio (sin aplicarlo). */
export async function previewPaddlePlanChange(
  s: PaddleSubscription,
  plan: PaddlePlan
): Promise<PaddleChargePreview> {
  const body = planChangeBody(s, plan);
  if (!body.items) return { action: "none", amount: null, currency: null };
  const preview = await paddleFetch<{
    update_summary?: { result?: { action?: string; amount?: string; currency_code?: string } } | null;
  }>(`/subscriptions/${s.id}/preview`, { method: "PATCH", body: JSON.stringify(body) });
  const result = preview.update_summary?.result;
  const action = result?.action === "charge" || result?.action === "credit" ? result.action : "none";
  return { action, amount: result?.amount ?? null, currency: result?.currency_code ?? null };
}

/** Aplica el cambio de plan o la reactivación; devuelve la suscripción actualizada. */
export function changePaddlePlan(s: PaddleSubscription, plan: PaddlePlan) {
  return paddleFetch<PaddleSubscription>(`/subscriptions/${s.id}`, {
    method: "PATCH",
    body: JSON.stringify(planChangeBody(s, plan)),
  });
}

/**
 * Traduce el estado de Paddle al de la tabla `subscriptions`. Una cancelación
 * programada cuenta como `cancelled` con acceso hasta `effective_at`, igual
 * que al cancelar en PayPal con `keepAccess`.
 */
export function mapPaddleSubscription(s: PaddleSubscription, now: Date = new Date()) {
  const trialEnd = s.items?.find((i) => i.trial_dates)?.trial_dates?.ends_at ?? null;
  // Solo se escribe trial_ends_at si Paddle lo informa: no se borra al terminar la prueba.
  const trial = trialEnd ? { trial_ends_at: trialEnd } : {};
  const periodEnd = s.current_billing_period?.ends_at ?? s.next_billed_at ?? trialEnd;
  if (s.status === "canceled") {
    return { status: "cancelled", current_period_end: s.canceled_at ?? now.toISOString(), ...trial };
  }
  if (s.scheduled_change?.action === "cancel") {
    return { status: "cancelled", current_period_end: s.scheduled_change.effective_at, ...trial };
  }
  const status = s.status === "active" || s.status === "trialing" ? "active" : "past_due";
  return { status, current_period_end: periodEnd, ...trial };
}

/** Por defecto Paddle cancela al final del periodo ya pagado. */
export function cancelPaddleSubscription(
  id: string,
  effectiveFrom: "next_billing_period" | "immediately" = "next_billing_period"
) {
  return paddleFetch(`/subscriptions/${id}/cancel`, {
    method: "POST",
    body: JSON.stringify({ effective_from: effectiveFrom }),
  });
}

const hexToBytes = (hex: string) =>
  new Uint8Array(hex.match(/../g)?.map((b) => parseInt(b, 16)) ?? []);

/**
 * Verifica la cabecera `Paddle-Signature` (`ts=...;h1=...`) sobre `ts:cuerpo`
 * con HMAC-SHA256. `subtle.verify` compara en tiempo constante.
 * shortcut: tolerancia de 5 min contra repeticiones, bajar si Paddle lo permite.
 */
export async function verifyPaddleSignature(
  rawBody: string,
  header: string | null,
  secret: string,
  now: number = Date.now(),
  toleranceMs = 5 * 60 * 1000
): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = header.split(";").map((p) => p.split("=") as [string, string]);
  const ts = parts.find(([k]) => k === "ts")?.[1];
  const sigs = parts.filter(([k]) => k === "h1").map(([, v]) => v);
  if (!ts || sigs.length === 0 || Math.abs(now - Number(ts) * 1000) > toleranceMs) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const data = new TextEncoder().encode(`${ts}:${rawBody}`);
  for (const sig of sigs) {
    if (/^[0-9a-f]{64}$/i.test(sig) && (await crypto.subtle.verify("HMAC", key, hexToBytes(sig), data))) {
      return true;
    }
  }
  return false;
}
