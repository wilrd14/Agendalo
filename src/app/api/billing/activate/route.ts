import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { acquireAccountOperation, releaseAccountOperation } from "@/lib/account-operation";
import { signupTrialEnd, verifyFreeTrialPlan } from "@/lib/signup-trial";
import { activatePaypalSubscription, getPaypalSubscription } from "@/lib/paypal";
import { cancelSubscriptionRow, cancelSupersededSubscriptions, expireOtherPendingSubscriptions, isPendingStale } from "@/lib/subscriptions";
import { finalizePaddleCheckout } from "@/lib/paddle-billing";

export const maxDuration = 60;

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  const siteOrigin = new URL(process.env.NEXT_PUBLIC_SITE_URL || req.url).origin;
  if (origin !== siteOrigin) return fail("Solicitud no autorizada.", 403);
  const body = await req.json().catch(() => null);
  if (typeof body?.subscriptionId !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.subscriptionId)) {
    return fail("Suscripción no válida.", 400);
  }
  try {
    const auth = await createClient();
    const { data: { user } } = await auth.auth.getUser();
    if (!user) return fail("No autorizado.", 401);
    const service = createServiceClient();
    const lease = await acquireAccountOperation(service, user.id);
    if (!lease) return fail("Hay otra operación de cuenta en curso.", 409);

    try {
      const { data: business, error: businessError } = await service
        .from("businesses").select("id").eq("owner_id", user.id).maybeSingle();
      if (businessError) throw businessError;
      if (!business) return fail("No se encontró tu negocio.", 404);

      const { data: pending, error } = await service.from("subscriptions")
        .select("id, plan, status, paypal_subscription_id, paddle_transaction_id, created_at, requires_server_activation,signup_trial,current_period_end")
        .eq("id", body.subscriptionId).eq("business_id", business.id).maybeSingle();
      if (error) throw error;
      // Checkout de Paddle: se confirma consultando la transacción en Paddle.
      if (pending?.paddle_transaction_id) {
        if (pending.status === "active") return NextResponse.json({ active: true });
        if (pending.status !== "approval_pending") {
          return fail("Este intento ya no está disponible. Inicia uno nuevo si quieres suscribirte.", 409);
        }
        const result = await finalizePaddleCheckout(service, pending, { ownerId: user.id, businessId: business.id });
        if (result === "active") return NextResponse.json({ active: true });
        if (result === "pending") return NextResponse.json({ active: false }, { status: 202 });
        return fail("Paddle no confirmó este pago. No se activó ningún plan.", 409);
      }
      if (!pending?.requires_server_activation || !pending.paypal_subscription_id) {
        return fail("No se encontró una suscripción para activar.", 404);
      }
      if (pending.status === "active") return NextResponse.json({ active: true });
      if (pending.status !== "approval_pending" || isPendingStale(pending)) {
        return fail("Este intento ya no está disponible. Inicia uno nuevo si quieres suscribirte.", 409);
      }
      let detail = await getPaypalSubscription(pending.paypal_subscription_id);
      if (pending.signup_trial && detail.status === "APPROVED") {
        if ((pending.plan !== "basic" && pending.plan !== "pro") ||
            !detail.plan_id || await verifyFreeTrialPlan(pending.plan) !== detail.plan_id) {
          return fail("PayPal no confirmó los términos de la prueba. No se activó el cobro.", 503);
        }
        const startsAt = Date.parse(detail.start_time ?? "");
        if (!Number.isFinite(startsAt) || startsAt - Date.now() < 22 * 60 * 60 * 1000) {
          return fail("Este intento de prueba venció antes de activarse. Cancela o cierra la cuenta para evitar un cobro.", 409);
        }
      }
      if (detail.status === "APPROVED") {
        try {
          await activatePaypalSubscription(pending.paypal_subscription_id);
        } catch (error) {
          detail = await getPaypalSubscription(pending.paypal_subscription_id);
          if (detail.status !== "ACTIVE") throw error;
        }
        detail = await getPaypalSubscription(pending.paypal_subscription_id);
      } else if (detail.status !== "ACTIVE") {
        return fail("PayPal aún no ha confirmado tu aprobación.", 409);
      }
      if (detail.status !== "ACTIVE") {
        return NextResponse.json({ active: false }, { status: 202 });
      }
      const trialEnd = pending.signup_trial ? signupTrialEnd(detail) : null;
      if (pending.signup_trial && !trialEnd) {
        // If PayPal hasn't exposed the billing date yet, stay pending and
        // retry verification. If it reports an unsafe date, stop renewal.
        if (detail.billing_info?.next_billing_time) {
          const cancelled = await cancelSubscriptionRow(service, pending, "No se pudo garantizar la prueba completa");
          if (cancelled) return fail("No pudimos garantizar los 14 días. Se canceló la renovación.", 502);
        }
        return fail("PayPal aún no confirmó la fecha del primer cobro. Revisa el estado antes de reintentar.", 503);
      }
      const next = detail.billing_info?.next_billing_time;
      const { error: updateError } = await service.from("subscriptions").update({
        status: "active",
        ...(trialEnd ? { trial_ends_at: trialEnd } : {}),
        ...(trialEnd ? { current_period_end: trialEnd }
          : next && Number.isFinite(Date.parse(next)) ? { current_period_end: new Date(next).toISOString() } : {}),
      }).eq("id", pending.id);
      if (updateError) throw updateError;
      await cancelSupersededSubscriptions(service, business.id, pending.id);
      await expireOtherPendingSubscriptions(service, business.id, pending.id);
      return NextResponse.json(trialEnd ? { active: true, trialEndsAt: trialEnd } : { active: true });
    } finally {
      try { await releaseAccountOperation(service, user.id, lease); } catch { /* lease expires */ }
    }
  } catch (error) {
    console.error("billing/activate: failed", error);
    return fail("No pudimos verificar la activación. Consulta el estado antes de reintentar.", 502);
  }
}
