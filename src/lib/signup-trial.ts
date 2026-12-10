import type { SupabaseClient } from "@supabase/supabase-js";
import { getPaypalSubscription, getPaypalSubscriptionPlan } from "@/lib/paypal";
import { TRIAL_DAYS, TRIAL_MS } from "@/lib/plans";
import { pickCurrentSubscription, type SubscriptionRecord } from "@/lib/subscriptions";

export const trialPlans = {
  basic: { id: process.env.PAYPAL_TRIAL_BASIC_ID, usd: 85 },
  pro: { id: process.env.PAYPAL_TRIAL_PRO_ID, usd: 170 },
};
export type TrialPlan = keyof typeof trialPlans;

export async function verifyFreeTrialPlan(plan: TrialPlan) {
  const config = trialPlans[plan];
  if (!config.id) return null;
  const detail = await getPaypalSubscriptionPlan(config.id);
  const cycles = detail.billing_cycles ?? [];
  const [free, regular] = cycles;
  const freePrice = free?.pricing_scheme?.fixed_price;
  const monthlyPrice = regular?.pricing_scheme?.fixed_price;
  const setupFee = detail.payment_preferences?.setup_fee;
  if (
    detail.status !== "ACTIVE" || cycles.length !== 2 ||
    free?.tenure_type !== "TRIAL" || free.sequence !== 1 || free.total_cycles !== 1 ||
    free.frequency?.interval_unit !== "DAY" || free.frequency?.interval_count !== TRIAL_DAYS ||
    (freePrice != null && Number(freePrice.value) !== 0) ||
    regular?.tenure_type !== "REGULAR" || regular.sequence !== 2 || regular.total_cycles !== 0 ||
    regular.frequency?.interval_unit !== "MONTH" || regular.frequency?.interval_count !== 1 ||
    monthlyPrice?.currency_code !== "USD" || Number(monthlyPrice.value) !== config.usd ||
    (setupFee != null && Number(setupFee.value) !== 0)
  ) return null;
  return config.id;
}

export function signupTrialEnd(detail: Awaited<ReturnType<typeof getPaypalSubscription>>, now = Date.now()) {
  const next = Date.parse(detail.billing_info?.next_billing_time ?? "");
  const initial = Date.parse(detail.start_time ?? "");
  const lastAmount = detail.billing_info?.last_payment?.amount?.value;
  // Do not advertise an unverified schedule or treat a paid cycle as a new trial.
  if (detail.status !== "ACTIVE" || !Number.isFinite(next) || !Number.isFinite(initial) ||
    (lastAmount != null && Number(lastAmount) !== 0)) return null;
  const day = 24 * 60 * 60 * 1000;
  // With a future start PayPal reports the scheduled $0 cycle first (at its
  // billing cutoff). Once it starts, it reports the first regular payment.
  const delta = next - initial;
  const firstCharge = Math.abs(delta) < day && next > now
    ? next + TRIAL_MS
    : Math.abs(delta - TRIAL_MS) < day ? next : NaN;
  if (!Number.isFinite(firstCharge) || firstCharge - now < TRIAL_MS) return null;
  return new Date(firstCharge).toISOString();
}

export async function hasBusinessBookingAccess(supabase: SupabaseClient, businessId: string) {
  const { data: business, error } = await supabase.from("businesses")
    .select("signup_trial_required").eq("id", businessId).maybeSingle();
  if (error || !business) return false;
  if (!business.signup_trial_required) return true;
  const { data, error: billingError } = await supabase.from("subscriptions")
    .select("id,plan,status,paypal_subscription_id,current_period_end,created_at")
    .eq("business_id", businessId).in("status", ["active","past_due","cancelled"])
    .order("created_at",{ascending:false}).limit(20);
  return !billingError && Boolean(pickCurrentSubscription((data ?? []) as SubscriptionRecord[]));
}
