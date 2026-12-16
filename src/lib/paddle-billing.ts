import type { SupabaseClient } from "@supabase/supabase-js";
import {
  cancelPaddleTransaction,
  changePaddlePlan,
  confirmPaddleTransaction,
  createPaddleCheckoutTransaction,
  getPaddleSubscription,
  mapPaddleSubscription,
  PaddleError,
  paddlePlanChangeKind,
  paddlePlanOf,
  previewPaddlePlanChange,
  type PaddlePlan,
  type PaddleSubscription,
} from "@/lib/paddle";
import {
  BILLABLE_STATUSES,
  cancelSupersededSubscriptions,
  pickCurrentSubscription,
  type SubscriptionRecord,
  expireOtherPendingSubscriptions,
  expirePendingSubscription,
  isPendingStale,
} from "@/lib/subscriptions";

/** Fila de `subscriptions` de un checkout de Paddle abierto desde Facturación. */
export interface PaddleCheckoutRow {
  id: string;
  plan: string | null;
  status: string | null;
  paddle_transaction_id?: string | null;
}

/** Campos de la fila que salen de la suscripción de Paddle (estado, periodo, plan). */
export function paddleRowUpdate(sub: PaddleSubscription) {
  const plan = paddlePlanOf(sub);
  return { ...mapPaddleSubscription(sub), ...(plan ? { plan } : {}) };
}

export type FinalizeResult = "active" | "pending" | "failed";

/**
 * Cierra un checkout de Paddle de Facturación: si Paddle confirma el pago, la
 * fila pasa a ser el plan vigente con su `paddle_subscription_id` y se da de
 * baja el plan anterior (para no cobrar dos veces). Si la transacción no es
 * de este negocio o se anuló, la fila caduca. Idempotente.
 * `service` debe ser el cliente con service role y quien llama debe tener el
 * lease de la cuenta.
 */
export async function finalizePaddleCheckout(
  service: SupabaseClient,
  row: PaddleCheckoutRow,
  ids: { ownerId: string; businessId: string }
): Promise<FinalizeResult> {
  if (row.status === "active") return "active";
  if (!row.paddle_transaction_id || (row.plan !== "basic" && row.plan !== "pro")) return "failed";
  const result = await confirmPaddleTransaction(row.paddle_transaction_id, {
    ownerId: ids.ownerId,
    businessId: ids.businessId,
    plan: row.plan as PaddlePlan,
  });
  if (result.state === "pending") return "pending";
  if (result.state === "failed") {
    await expirePendingSubscription(service, row.id);
    return "failed";
  }
  const { error } = await service
    .from("subscriptions")
    .update({
      ...paddleRowUpdate(result.subscription),
      paddle_subscription_id: result.subscription.id,
      requires_server_activation: false,
    })
    .eq("id", row.id);
  if (error) throw error;
  await cancelSupersededSubscriptions(service, ids.businessId, row.id);
  await expireOtherPendingSubscriptions(service, ids.businessId, row.id);
  return "active";
}

/**
 * Resuelve los checkouts de Paddle pendientes del negocio antes de abrir otro
 * o de descartarlos: si alguno ya se pagó, se activa; los demás se anulan en
 * Paddle (para que no se puedan pagar después) y caducan. Uno que Paddle no
 * deja anular se queda pendiente para revisarlo luego. Devuelve true si
 * alguno quedó activo.
 */
export async function settlePaddleCheckouts(
  service: SupabaseClient,
  ids: { ownerId: string; businessId: string },
  { stale = false }: { stale?: boolean } = {}
): Promise<boolean> {
  const { data, error } = await service
    .from("subscriptions")
    .select("id, plan, status, paddle_transaction_id, created_at")
    .eq("business_id", ids.businessId)
    .eq("status", "approval_pending")
    .not("paddle_transaction_id", "is", null);
  if (error) throw error;
  let activated = false;
  for (const row of (data ?? []) as (PaddleCheckoutRow & { created_at?: string | null })[]) {
    // La consulta ya filtra; se repite aquí para no tocar nunca una fila vigente.
    if (row.status !== "approval_pending" || !row.paddle_transaction_id) continue;
    if (stale && !isPendingStale(row)) continue;
    const result = await finalizePaddleCheckout(service, row, ids).catch(() => "pending" as const);
    if (result === "active") activated = true;
    if (result !== "pending") continue;
    if (await cancelPaddleTransaction(row.paddle_transaction_id!)) {
      await expirePendingSubscription(service, row.id);
    }
  }
  return activated;
}

type Result = { status: number; body: Record<string, unknown> };
const err = (status: number, error: string, extra: Record<string, unknown> = {}): Result =>
  ({ status, body: { error, ...extra } });
const planLabel = (plan: PaddlePlan) => (plan === "pro" ? "Pro" : "Basic");

type BillingRow = SubscriptionRecord & { paddle_subscription_id?: string | null };

/**
 * Contratar o cambiar de plan desde Facturación con Paddle.
 *
 * - Con una suscripción de Paddle vigente se cambia en sitio (PATCH): en
 *   prueba sin cobro; con el plan pagado, Paddle cobra o acredita la
 *   diferencia prorrateada en el momento. Una baja programada se quita
 *   («reactivar»). La primera llamada solo devuelve qué pasará (`confirm`);
 *   el cambio se aplica cuando el navegador repite con `confirm: true`.
 * - Sin ella (sin plan, plan de PayPal o Paddle ya terminado) se abre un
 *   checkout de Paddle sin prueba. La fila queda `approval_pending` con el id
 *   de la transacción y se activa al confirmarse el pago (activate o sync).
 */
export async function startPaddleBilling(
  service: SupabaseClient,
  input: { ownerId: string; email: string | null; businessId: string; plan: PaddlePlan; confirm: boolean }
): Promise<Result> {
  const { ownerId, businessId, plan } = input;
  const ids = { ownerId, businessId };
  const { data, error } = await service
    .from("subscriptions")
    .select("id, plan, status, paypal_subscription_id, paddle_subscription_id, current_period_end, created_at, signup_trial, trial_ends_at")
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw error;
  const rows = (data ?? []) as BillingRow[];

  // Una prueba de PayPal del alta no se puede cambiar en sitio.
  if (rows.some((r) => r.signup_trial && r.paypal_subscription_id && (
    (r.status === "approval_pending" && Date.now() - Date.parse(r.created_at ?? "") < 86400000) ||
    (r.trial_ends_at && Date.parse(r.trial_ends_at) > Date.now())
  ))) return err(409, "Completa o disfruta tu prueba antes de contratar otro plan.");

  const current = pickCurrentSubscription(rows);
  if (current?.paddle_subscription_id) {
    const sub = await getPaddleSubscription(current.paddle_subscription_id);
    if (sub.status !== "canceled") {
      return changeInPlace(service, current, sub, plan, input.confirm, ids);
    }
    // Ya terminó en Paddle: se guarda y se contrata de nuevo con checkout.
    await service.from("subscriptions").update(paddleRowUpdate(sub)).eq("id", current.id);
  }

  if (current && current.plan === plan &&
      (BILLABLE_STATUSES as readonly string[]).includes(current.status ?? "")) {
    return err(400, `Ya tienes el plan ${planLabel(plan)}`);
  }

  // Un checkout anterior pudo pagarse sin que nos enteráramos: se activa
  // antes de abrir otro (cobro doble) y los que no se pagaron se anulan.
  if (await settlePaddleCheckouts(service, ids)) {
    return err(409, "Tu pago anterior ya se confirmó. Revisa tu plan antes de contratar otro.", { refresh: true });
  }

  const txn = await createPaddleCheckoutTransaction(plan, ids);
  const now = Date.now();
  const { data: row, error: insertError } = await service
    .from("subscriptions")
    .insert({
      business_id: businessId,
      plan,
      status: "approval_pending",
      requires_server_activation: true,
      paddle_transaction_id: txn.id,
      current_period_start: new Date(now).toISOString(),
      current_period_end: new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString(),
    })
    .select("id")
    .single();
  if (insertError) throw insertError;
  return { status: 200, body: { transactionId: txn.id, subscriptionId: row.id, email: input.email } };
}

async function changeInPlace(
  service: SupabaseClient,
  current: BillingRow,
  sub: PaddleSubscription,
  plan: PaddlePlan,
  confirm: boolean,
  ids: { ownerId: string; businessId: string }
): Promise<Result> {
  if (sub.custom_data?.owner_id && sub.custom_data.owner_id !== ids.ownerId) {
    return err(409, "Esta suscripción de Paddle no corresponde a tu cuenta. Contacta con soporte.");
  }
  if (sub.status === "past_due") {
    return err(409, "Tienes un pago pendiente en Paddle. Actualiza tu método de pago antes de cambiar de plan.");
  }
  if (sub.status === "paused") {
    return err(409, "Tu suscripción está pausada en Paddle. Contacta con soporte para reanudarla.");
  }
  const kind = paddlePlanChangeKind(sub, plan);
  if (!kind) return err(400, `Ya tienes el plan ${planLabel(plan)}`);

  if (!confirm) {
    const preview = kind === "change"
      ? await previewPaddlePlanChange(sub, plan)
      : { action: "none" as const, amount: null, currency: null };
    return {
      status: 200,
      body: {
        confirm: {
          kind,
          plan,
          from: paddlePlanOf(sub),
          preview,
          nextBilledAt: sub.next_billed_at ?? null,
        },
      },
    };
  }

  let updated: PaddleSubscription;
  try {
    updated = await changePaddlePlan(sub, plan);
  } catch (e) {
    if (e instanceof PaddleError && e.status < 500) {
      console.error("billing/start: Paddle rechazó el cambio", e.code);
      return err(402, kind === "change"
        ? "Paddle no pudo aplicar el cambio (por ejemplo, no se pudo cobrar la diferencia). Tu plan sigue igual."
        : "Paddle no pudo aplicar el cambio. Tu plan sigue igual.");
    }
    throw e;
  }
  const { error } = await service.from("subscriptions").update(paddleRowUpdate(updated)).eq("id", current.id);
  if (error) throw error;
  await settlePaddleCheckouts(service, ids);
  return { status: 200, body: { changed: true, kind, plan: paddlePlanOf(updated) ?? plan } };
}

/** Fila de `onboarding_trial_checkouts` (alta con prueba). */
export interface SignupTrialCheckout {
  plan: string | null;
  paddle_transaction_id?: string | null;
  paddle_subscription_id?: string | null;
}

/**
 * Confirma en Paddle el pago de la prueba del alta sin esperar al webhook:
 * si la transacción ya creó la suscripción, deja la fila aprobada como lo
 * haría el webhook (y con `created_at` nuevo, igual que él). Idempotente.
 */
export async function confirmPaddleSignupTrial(
  service: SupabaseClient,
  ownerId: string,
  row: SignupTrialCheckout
): Promise<"approved" | "pending" | "failed"> {
  if (row.paddle_subscription_id) return "approved";
  if (!row.paddle_transaction_id || (row.plan !== "basic" && row.plan !== "pro")) return "failed";
  const result = await confirmPaddleTransaction(row.paddle_transaction_id, {
    ownerId,
    plan: row.plan as PaddlePlan,
  });
  if (result.state !== "paid") return result.state;
  const mapped = mapPaddleSubscription(result.subscription);
  if (mapped.status !== "active") return "failed";
  const now = new Date().toISOString();
  const { error } = await service
    .from("onboarding_trial_checkouts")
    .update({
      paddle_subscription_id: result.subscription.id,
      trial_ends_at: "trial_ends_at" in mapped ? mapped.trial_ends_at : null,
      created_at: now,
      approved_at: now,
    })
    .eq("owner_id", ownerId)
    .eq("paddle_transaction_id", row.paddle_transaction_id)
    .is("paddle_subscription_id", null);
  if (error) throw error;
  return "approved";
}
