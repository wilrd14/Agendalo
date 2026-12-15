import type { SupabaseClient } from "@supabase/supabase-js";
import {
  cancelPaddleSubscription,
  cancelPaddleTransaction,
  getPaddleTransaction,
  paddleFetch,
  type PaddleSubscription,
} from "@/lib/paddle";
import { cancelPaypalSubscription, getPaypalSubscription } from "@/lib/paypal";

/** Estados en los que una suscripción puede seguir cobrando (PayPal o Paddle). */
export const BILLABLE_STATUSES = ["active", "past_due"] as const;

/** Estados que cuentan como «el negocio ya tuvo un plan pagado». */
export const PAID_HISTORY_STATUSES = ["active", "past_due", "cancelled"] as const;

/** Un cambio de plan sin aprobar (PayPal) o sin pagar (Paddle) caduca a las 24 h. */
export const PENDING_TTL_MS = 24 * 60 * 60 * 1000;

export interface SubscriptionRecord {
  id: string;
  plan: "basic" | "pro" | null;
  status: string | null;
  paypal_subscription_id: string | null;
  paddle_subscription_id?: string | null;
  paddle_transaction_id?: string | null;
  current_period_start?: string | null;
  current_period_end: string | null;
  created_at?: string | null;
  requires_server_activation?: boolean;
  signup_trial?: boolean;
  trial_ends_at?: string | null;
}

interface SubscriptionRow {
  id: string;
  paypal_subscription_id: string | null;
  paddle_subscription_id?: string | null;
  paddle_transaction_id?: string | null;
  current_period_end?: string | null;
  trial_ends_at?: string | null;
}

function toTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? null : t;
}

/**
 * Una suscripción da acceso al plan si está cobrando (active/past_due) o si
 * se canceló pero el periodo ya pagado aún no termina.
 */
export function isSubscriptionInForce(
  sub: Pick<SubscriptionRecord, "status" | "current_period_end">,
  now: number = Date.now()
): boolean {
  if (sub.status === "active" || sub.status === "past_due") return true;
  if (sub.status === "cancelled") {
    const end = toTime(sub.current_period_end);
    return end !== null && end > now;
  }
  return false;
}

function byNewest<T extends Pick<SubscriptionRecord, "created_at">>(a: T, b: T) {
  return (toTime(b.created_at) ?? 0) - (toTime(a.created_at) ?? 0);
}

/**
 * La suscripción vigente del negocio: primero la que cobra (la más reciente),
 * si no, una cancelada con periodo aún pagado. Nunca una pendiente de
 * aprobación: eso es un cambio de plan en curso, no el plan que se tiene.
 */
export function pickCurrentSubscription<T extends SubscriptionRecord>(
  rows: T[],
  now: number = Date.now()
): T | null {
  const billing = rows
    .filter((r) => r.status === "active" || r.status === "past_due")
    .sort(byNewest);
  if (billing.length > 0) return billing[0];

  const paidUp = rows.filter((r) => isSubscriptionInForce(r, now)).sort(byNewest);
  return paidUp[0] ?? null;
}

export function isPendingStale(
  sub: Pick<SubscriptionRecord, "created_at">,
  now: number = Date.now()
): boolean {
  const created = toTime(sub.created_at);
  return created === null || now - created > PENDING_TTL_MS;
}

/** El cambio de plan pendiente de aprobación más reciente que no caducó. */
export function pickPendingSubscription<T extends SubscriptionRecord>(
  rows: T[],
  now: number = Date.now()
): T | null {
  const pending = rows
    .filter((r) => r.status === "approval_pending" && !isPendingStale(r, now))
    .sort(byNewest);
  return pending[0] ?? null;
}

/** Fin del periodo pagado según PayPal (`next_billing_time`), si lo hay. */
async function paypalPeriodEnd(paypalId: string): Promise<string | null> {
  try {
    const detail = await getPaypalSubscription(paypalId);
    const next = detail.billing_info?.next_billing_time;
    return next && toTime(next) !== null ? new Date(next).toISOString() : null;
  } catch {
    return null;
  }
}

/**
 * Cancela una suscripción en PayPal y la marca como cancelada en la BD.
 * Si PayPal rechaza la cancelación porque ya no estaba vigente
 * (CANCELLED/EXPIRED), igual se marca. Devuelve false si sigue viva en PayPal.
 * `supabase` debe ser el cliente con service role (RLS no permite UPDATE).
 *
 * - `keepAccess: true` (la dueña cancela): se guarda como `current_period_end`
 *   el próximo cobro que PayPal tenía programado, leído ANTES de cancelar
 *   (después PayPal ya no lo informa), para que conserve el plan hasta ahí.
 * - Sin `keepAccess` (la reemplaza otro plan): el acceso termina ahora.
 */
export async function cancelSubscriptionRow(
  supabase: SupabaseClient,
  sub: SubscriptionRow,
  reason: string,
  { keepAccess = false }: { keepAccess?: boolean } = {}
): Promise<boolean> {
  const nowIso = new Date().toISOString();
  let periodEnd: string = nowIso;

  if (sub.paddle_subscription_id) {
    // keepAccess: Paddle cancela al final del periodo pagado (o de la prueba);
    // si no, se cancela ya. Si ya estaba cancelada, se da por buena.
    let canceled: PaddleSubscription | null = null;
    try {
      canceled = (await cancelPaddleSubscription(
        sub.paddle_subscription_id,
        keepAccess ? "next_billing_period" : "immediately"
      )) as PaddleSubscription;
    } catch (err) {
      const detail = await paddleFetch<PaddleSubscription>(
        `/subscriptions/${sub.paddle_subscription_id}`
      ).catch(() => null);
      if (detail?.status !== "canceled") {
        console.error(`subscriptions: no se pudo cancelar ${sub.paddle_subscription_id}`, err);
        return false;
      }
    }
    if (keepAccess && canceled?.scheduled_change?.effective_at) {
      periodEnd = canceled.scheduled_change.effective_at;
    }
    await supabase
      .from("subscriptions")
      .update({ status: "cancelled", current_period_end: periodEnd })
      .eq("id", sub.id);
    return true;
  }

  if (keepAccess) {
    const fromPaypal = sub.paypal_subscription_id
      ? await paypalPeriodEnd(sub.paypal_subscription_id)
      : null;
    const stored = toTime(sub.current_period_end);
    const trialEnd = toTime(sub.trial_ends_at);
    periodEnd =
      (trialEnd !== null && trialEnd > Date.now() ? new Date(trialEnd).toISOString() : fromPaypal) ??
      (stored !== null && stored > Date.now() ? new Date(stored).toISOString() : nowIso);
  }

  if (sub.paypal_subscription_id) {
    try {
      await cancelPaypalSubscription(sub.paypal_subscription_id, reason);
    } catch (err) {
      const detail = await getPaypalSubscription(sub.paypal_subscription_id).catch(
        () => null
      );
      if (detail?.status !== "CANCELLED" && detail?.status !== "EXPIRED") {
        console.error(
          `subscriptions: no se pudo cancelar ${sub.paypal_subscription_id}`,
          err
        );
        return false;
      }
    }
  }

  await supabase
    .from("subscriptions")
    .update({ status: "cancelled", current_period_end: periodEnd })
    .eq("id", sub.id);
  return true;
}

/**
 * New checkouts use PayPal CONTINUE and need a server-side activation.
 * The caller must hold the account lease so activation cannot race deletion.
 * Never infer this protection for old subscriptions from the local status.
 */
export async function prepareSubscriptionForAccountClosure(
  supabase: SupabaseClient,
  sub: SubscriptionRow & { status?: string | null; requires_server_activation?: boolean }
): Promise<boolean> {
  if (sub.paddle_subscription_id) {
    return cancelSubscriptionRow(supabase, sub, "El titular cerró su cuenta en Agendalo");
  }
  if (sub.paddle_transaction_id) {
    // Checkout de Paddle sin suscripción guardada: se anula; si ya se pagó,
    // se cancela ya la suscripción que creó (no puede quedar cobrando).
    const txn = await getPaddleTransaction(sub.paddle_transaction_id).catch(() => null);
    if (!txn) return false;
    if (txn.status === "canceled") return true;
    if (txn.subscription_id) {
      return cancelSubscriptionRow(
        supabase,
        { ...sub, paddle_subscription_id: txn.subscription_id },
        "El titular cerró su cuenta en Agendalo"
      );
    }
    return cancelPaddleTransaction(sub.paddle_transaction_id);
  }
  if (!sub.paypal_subscription_id) return true;
  if (
    sub.requires_server_activation === true &&
    (sub.status === "approval_pending" || sub.status === "expired")
  ) {
    const detail = await getPaypalSubscription(sub.paypal_subscription_id).catch(() => null);
    if (!detail) return false;
    if (["APPROVAL_PENDING", "APPROVED", "CANCELLED", "EXPIRED"].includes(detail.status)) return true;
    if (detail.status !== "ACTIVE" && detail.status !== "SUSPENDED") return false;
  }
  return cancelSubscriptionRow(supabase, sub, "El titular cerró su cuenta en Agendalo");
}

/**
 * Al cambiar de plan, PayPal crea una suscripción nueva y la anterior sigue
 * cobrando. Cuando la nueva queda activa, se da de baja cualquier otra
 * vigente del negocio. Se hace al activarse (no al iniciar el cambio) para
 * que quien abandona la aprobación en PayPal no pierda el plan que tenía.
 */
export async function cancelSupersededSubscriptions(
  supabase: SupabaseClient,
  businessId: string,
  keepId: string
): Promise<void> {
  const { data } = await supabase
    .from("subscriptions")
    .select("id, paypal_subscription_id, paddle_subscription_id")
    .eq("business_id", businessId)
    .in("status", [...BILLABLE_STATUSES])
    .neq("id", keepId);

  for (const sub of (data ?? []) as SubscriptionRow[]) {
    await cancelSubscriptionRow(supabase, sub, "Cambio de plan en Agendalo");
  }
}

/**
 * Cuando un cambio de plan se activa, cualquier otro pendiente del negocio
 * deja de tener sentido: se marca como caducado.
 */
export async function expireOtherPendingSubscriptions(
  supabase: SupabaseClient,
  businessId: string,
  keepId: string
): Promise<void> {
  await supabase
    .from("subscriptions")
    .update({ status: "expired" })
    .eq("business_id", businessId)
    .eq("status", "approval_pending")
    .neq("id", keepId);
}

/** Expires the local checkout only; this does not revoke an old PayPal link. */
export async function expirePendingSubscription(
  supabase: SupabaseClient,
  id: string
): Promise<void> {
  await supabase.from("subscriptions").update({ status: "expired" }).eq("id", id);
}
