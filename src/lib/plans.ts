import type { SupabaseClient } from "@supabase/supabase-js";
import {
  PAID_HISTORY_STATUSES,
  pickCurrentSubscription,
  type SubscriptionRecord,
} from "@/lib/subscriptions";

export type BusinessPlan = "basic" | "pro" | null;

export const TRIAL_DAYS = 14;
export const TRIAL_MS = TRIAL_DAYS * 24 * 60 * 60 * 1000;

/** Nombre visible de cada plan. Siempre «Basic» y «Pro». */
export const PLAN_NAMES: Record<"basic" | "pro", string> = {
  basic: "Basic",
  pro: "Pro",
};

/** Límite de empleados por plan. */
export const EMPLOYEE_LIMITS: Record<"basic" | "pro", number> = {
  basic: 1,
  pro: 5,
};

async function fetchPaidHistory(
  supabase: SupabaseClient,
  businessId: string
): Promise<SubscriptionRecord[]> {
  const { data } = await supabase
    .from("subscriptions")
    .select("id, plan, status, paypal_subscription_id, current_period_end, created_at")
    .eq("business_id", businessId)
    .in("status", [...PAID_HISTORY_STATUSES])
    .order("created_at", { ascending: false })
    .limit(20);
  return (data ?? []) as SubscriptionRecord[];
}

function planOf(rows: SubscriptionRecord[]): BusinessPlan {
  return (pickCurrentSubscription(rows)?.plan as BusinessPlan) ?? null;
}

/**
 * Plan vigente del negocio: el de la suscripción que cobra, o el de una
 * cancelada cuyo periodo pagado aún no termina. `null` si no hay ninguno.
 */
export async function getActiveBusinessPlan(
  supabase: SupabaseClient,
  businessId: string
): Promise<BusinessPlan> {
  return planOf(await fetchPaidHistory(supabase, businessId));
}

export function isProPlan(plan: BusinessPlan): boolean {
  return plan === "pro";
}

export interface PayPalEligibility {
  allowed: boolean;
  plan: BusinessPlan;
  /** True when access comes from the free trial (no paid subscription yet). */
  onTrial: boolean;
  /** When the trial ends (only meaningful when onTrial is true). */
  trialEndsAt: string | null;
}

/**
 * Determina si el negocio puede cobrar online con PayPal.
 *
 * - Plan Pro vigente (incluida una cancelada con periodo pagado): sí.
 * - Plan Basic vigente: no (el cobro online es de Pro).
 * - Sin plan vigente: sí durante la prueba de 14 días desde que se creó el
 *   negocio, pero solo si nunca tuvo una suscripción pagada
 *   (active/past_due/cancelled). Quien ya pagó y canceló no vuelve a la prueba.
 */
export async function getPayPalEligibility(
  supabase: SupabaseClient,
  business: { id: string; created_at?: string | null }
): Promise<PayPalEligibility> {
  const history = await fetchPaidHistory(supabase, business.id);
  const plan = planOf(history);

  if (plan === "pro") {
    return { allowed: true, plan, onTrial: false, trialEndsAt: null };
  }

  if (plan === "basic" || history.length > 0) {
    return { allowed: false, plan, onTrial: false, trialEndsAt: null };
  }

  const createdAt = business.created_at
    ? new Date(business.created_at).getTime()
    : null;

  if (createdAt && !Number.isNaN(createdAt)) {
    const trialEndsAt = new Date(createdAt + TRIAL_MS);
    const onTrial = Date.now() < trialEndsAt.getTime();
    if (onTrial) {
      return {
        allowed: true,
        plan: null,
        onTrial: true,
        trialEndsAt: trialEndsAt.toISOString(),
      };
    }
  }

  return { allowed: false, plan: null, onTrial: false, trialEndsAt: null };
}
