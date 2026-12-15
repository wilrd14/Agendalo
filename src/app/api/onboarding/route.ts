import { NextRequest, NextResponse } from "next/server";
import { onboardingInput } from "@/lib/onboarding";
import { acquireAccountOperation, releaseAccountOperation } from "@/lib/account-operation";
import { getPaypalSubscription } from "@/lib/paypal";
import { confirmPaddleSignupTrial } from "@/lib/paddle-billing";
import { createClient, createServiceClient } from "@/lib/supabase/server";

export const maxDuration = 60;
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(req: NextRequest) {
  if (req.headers.get("origin") !== new URL(process.env.NEXT_PUBLIC_SITE_URL || req.url).origin) {
    return fail("Solicitud no autorizada.", 403);
  }
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return fail("Inicia sesión para continuar.", 401);
    if (!user.email || !user.email_confirmed_at) return fail("Confirma tu correo antes de configurar tu negocio.", 403);
    const input = onboardingInput.safeParse(await req.json().catch(() => null));
    if (!input.success) return fail("Revisa los datos de configuración.", 400);
    const service = createServiceClient();
    const lease = await acquireAccountOperation(service, user.id);
    if (!lease) return fail("Hay otra operación de cuenta en curso.", 409);
    try {
      const { data: checkout, error: readError } = await service.from("onboarding_trial_checkouts")
        .select("plan,paypal_subscription_id,paddle_subscription_id,paddle_transaction_id,created_at").eq("owner_id",user.id).maybeSingle();
      if (readError) throw readError;
      if (!checkout || checkout.plan !== input.data.plan || Date.now() - Date.parse(checkout.created_at) >= 2*60*60*1000) {
        return fail("Inicia la prueba del plan elegido antes de crear el negocio.", 409);
      }
      // Con Paddle, el webhook o la consulta a la transacción dejan la fila
      // aprobada (approved_at y paddle_subscription_id); la RPC lo exige.
      const paddle = Boolean(checkout.paddle_subscription_id || checkout.paddle_transaction_id);
      if (paddle && await confirmPaddleSignupTrial(service, user.id, checkout) !== "approved") {
        return fail("Paddle todavía no confirma el pago de tu prueba. Espera un momento e intenta de nuevo.", 409);
      }
      if (!paddle) {
        const detail = await getPaypalSubscription(checkout.paypal_subscription_id);
        if (detail.status !== "APPROVED") return fail("PayPal todavía no confirma la autorización para tu prueba.", 409);
        const { error: approveError } = await service.from("onboarding_trial_checkouts")
          .update({ approved_at: new Date().toISOString() }).eq("owner_id",user.id)
          .eq("paypal_subscription_id",checkout.paypal_subscription_id);
        if (approveError) throw approveError;
      }
      const { data: businessId, error } = await service.rpc("complete_business_onboarding", {
        p_owner_id: user.id, p_config: input.data,
      });
      if (error?.code === "23505") {
        return NextResponse.json({ error: "Ese enlace ya está en uso. Elige otro.", field: "slug" }, { status: 409 });
      }
      if (error) throw error;
      if (paddle) return NextResponse.json({ success: true, subscriptionId: null, activated: true });
      const { data: subscription } = await service.from("subscriptions").select("id")
        .eq("business_id",businessId).eq("paypal_subscription_id",checkout.paypal_subscription_id).maybeSingle();
      return NextResponse.json({ success: true, subscriptionId: subscription?.id ?? null });
    } finally {
      try { await releaseAccountOperation(service,user.id,lease); } catch { /* lease expires */ }
    }
  } catch (error) {
    console.error("Business onboarding failed", error);
    return fail("No pudimos crear tu negocio. Intenta de nuevo.", 503);
  }
}
