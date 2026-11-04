import type { SupabaseClient } from "@supabase/supabase-js";
import { cancelPaypalSubscription, getPaypalSubscription } from "@/lib/paypal";

/** Estados en los que una suscripción puede seguir cobrando en PayPal. */
export const BILLABLE_STATUSES = ["active", "past_due"] as const;

interface SubscriptionRow {
  id: string;
  paypal_subscription_id: string | null;
}

/**
 * Cancela una suscripción en PayPal y la marca como cancelada en la BD.
 * Si PayPal rechaza la cancelación porque ya no estaba vigente
 * (CANCELLED/EXPIRED), igual se marca. Devuelve false si sigue viva en PayPal.
 * `supabase` debe ser el cliente con service role (RLS no permite UPDATE).
 */
export async function cancelSubscriptionRow(
  supabase: SupabaseClient,
  sub: SubscriptionRow,
  reason: string
): Promise<boolean> {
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

  await supabase.from("subscriptions").update({ status: "cancelled" }).eq("id", sub.id);
  return true;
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
    .select("id, paypal_subscription_id")
    .eq("business_id", businessId)
    .in("status", [...BILLABLE_STATUSES])
    .neq("id", keepId);

  for (const sub of (data ?? []) as SubscriptionRow[]) {
    await cancelSubscriptionRow(supabase, sub, "Cambio de plan en Agendalo");
  }
}
