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
  if (!res.ok) throw new Error(`Paddle ${res.status} ${path}`);
  return ((await res.json()) as { data: T }).data;
}

export const PADDLE_PRICES = {
  basic: process.env.PADDLE_PRICE_BASIC,
  pro: process.env.PADDLE_PRICE_PRO,
};

/** Paddle se usa solo si hay clave y los dos precios; si no, queda PayPal. */
export const paddleEnabled = () =>
  Boolean(process.env.PADDLE_API_KEY && PADDLE_PRICES.basic && PADDLE_PRICES.pro);

/** Transacción de la prueba; `custom_data` pasa a la suscripción y llega por webhook. */
export function createPaddleTrialTransaction(plan: "basic" | "pro", ownerId: string) {
  return paddleFetch<{ id: string }>("/transactions", {
    method: "POST",
    body: JSON.stringify({
      items: [{ price_id: PADDLE_PRICES[plan], quantity: 1 }],
      custom_data: { owner_id: ownerId, plan },
    }),
  });
}

export interface PaddleSubscription {
  id: string;
  status: "active" | "trialing" | "past_due" | "paused" | "canceled";
  custom_data?: { owner_id?: string; plan?: string } | null;
  next_billed_at?: string | null;
  canceled_at?: string | null;
  scheduled_change?: { action: string; effective_at: string } | null;
  current_billing_period?: { ends_at: string } | null;
  items?: { trial_dates?: { ends_at: string } | null }[];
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
