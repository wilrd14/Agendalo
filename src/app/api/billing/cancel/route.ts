import { NextResponse } from "next/server";
import { acquireAccountOperation, releaseAccountOperation } from "@/lib/account-operation";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { getPaypalSubscription } from "@/lib/paypal";
import { signupTrialEnd } from "@/lib/signup-trial";
import { BILLABLE_STATUSES, cancelSubscriptionRow } from "@/lib/subscriptions";
import { settlePaddleCheckouts } from "@/lib/paddle-billing";

export async function POST() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const { data: business } = await supabase
      .from("businesses")
      .select("id")
      .eq("owner_id", user.id)
      .maybeSingle();

    if (!business) {
      return NextResponse.json(
        { error: "Negocio no encontrado" },
        { status: 400 }
      );
    }

    const service = createServiceClient();
    const lease = await acquireAccountOperation(service, user.id);
    if (!lease) return NextResponse.json({ error: "Hay otra operación de cuenta en curso." }, { status: 409 });
    try {
      // Puede haber más de una vigente (un cambio de plan que aún no se
      // limpió): cancelar es dejar de cobrar, así que se dan de baja todas.
      const { data: subs } = await supabase
        .from("subscriptions")
        .select("id,status,signup_trial,paypal_subscription_id,paddle_subscription_id,current_period_end,trial_ends_at")
        .eq("business_id", business.id)
        .in("status", [...BILLABLE_STATUSES, "approval_pending"]);

      const billable = (subs ?? []).filter((s) => (typeof s.paypal_subscription_id === "string" || typeof s.paddle_subscription_id === "string") &&
        (s.status !== "approval_pending" || s.signup_trial));
      if (billable.length === 0) {
        return NextResponse.json(
          { error: "No hay suscripción activa para cancelar" },
          { status: 400 }
        );
      }

      // Write with the service role: the RLS-enforced client no longer has
      // UPDATE access on `subscriptions` (see C-1 fix, migration 0017).
      let failed = 0;
      for (const sub of billable) {
        // Conserva el plan hasta el fin del periodo pagado (next_billing_time
        // de PayPal, leído antes de cancelar).
        let subToCancel = sub;
        if (sub.status === "approval_pending" && sub.signup_trial && sub.paypal_subscription_id) {
          const detail = await getPaypalSubscription(sub.paypal_subscription_id);
          if (detail.status === "APPROVED" || detail.status === "APPROVAL_PENDING") {
            const { error } = await service.from("subscriptions").update({ status: "expired" }).eq("id",sub.id);
            if (error) throw error;
            continue;
          }
          subToCancel = { ...sub, trial_ends_at: sub.trial_ends_at ?? signupTrialEnd(detail) };
        }
        const ok = await cancelSubscriptionRow(service, subToCancel, "Cancelado por el usuario", {
          keepAccess: true,
        });
        if (!ok) failed++;
      }

      if (failed > 0) {
        return NextResponse.json(
          { error: "No se pudo cancelar la suscripción, intenta de nuevo." },
          { status: 502 }
        );
      }

      // Un cambio de plan a medio aprobar ya no aplica. Los checkouts de
      // Paddle se anulan allí; uno que ya se pagó se activa y se cancela.
      if (await settlePaddleCheckouts(service, { ownerId: user.id, businessId: business.id }).catch(() => false)) {
        const { data: paid } = await service.from("subscriptions")
          .select("id,paypal_subscription_id,paddle_subscription_id,current_period_end,trial_ends_at")
          .eq("business_id", business.id).in("status", [...BILLABLE_STATUSES]);
        for (const sub of paid ?? []) {
          await cancelSubscriptionRow(service, sub, "Cancelado por el usuario", { keepAccess: true });
        }
      }
      await service
        .from("subscriptions")
        .update({ status: "expired" })
        .eq("business_id", business.id)
        .eq("status", "approval_pending")
        .is("paddle_transaction_id", null);

      return NextResponse.json({ ok: true });
    } finally {
      try { await releaseAccountOperation(service, user.id, lease); } catch { /* lease expires */ }
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error al cancelar suscripción";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
