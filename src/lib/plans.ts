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
}

/** Solo Pro vigente puede cobrar citas. La prueba y la elección del plan no habilitan PayPal. */
export async function getPayPalEligibility(
  supabase: SupabaseClient,
  businessId: string
): Promise<PayPalEligibility> {
  const plan = await getActiveBusinessPlan(supabase, businessId);
  return { allowed: isProPlan(plan), plan };
}
