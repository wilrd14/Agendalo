import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import {
  createPaypalSubscription,
  PAYPAL_PLANS,
} from "@/lib/paypal";
import { BILLABLE_STATUSES } from "@/lib/subscriptions";
import { acquireAccountOperation, releaseAccountOperation } from "@/lib/account-operation";
import { paddleEnabled } from "@/lib/paddle";
import { startPaddleBilling } from "@/lib/paddle-billing";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const body: { plan?: string; confirm?: boolean } = await req.json();
    const plan = body.plan as "basic" | "pro";

    if (plan !== "basic" && plan !== "pro") {
      return NextResponse.json({ error: "Plan inválido" }, { status: 400 });
    }

    // Con Paddle configurado, Facturación contrata y cambia de plan en Paddle.
    // Sin Paddle (producción hasta salir en vivo) sigue el flujo de PayPal.
    const usePaddle = paddleEnabled();
    const planId = PAYPAL_PLANS[plan];
    if (!usePaddle && !planId) {
      return NextResponse.json(
        { error: "Plan no configurado en el servidor" },
        { status: 500 }
      );
    }

    const { data: business } = await supabase
      .from("businesses")
      .select("id")
      .eq("owner_id", user.id)
      .maybeSingle();

    if (!business) {
      return NextResponse.json(
        { error: "Configura tu negocio primero" },
        { status: 400 }
      );
    }

    const serviceSupabase = createServiceClient();
    const lease = await acquireAccountOperation(serviceSupabase, user.id);
    if (!lease) {
      return NextResponse.json(
        { error: "Hay otra operación de cuenta en curso. Intenta de nuevo en un momento." },
        { status: 409 }
      );
    }

    try {
      if (usePaddle) {
        const result = await startPaddleBilling(serviceSupabase, {
          ownerId: user.id,
          email: user.email ?? null,
          businessId: business.id,
          plan,
          confirm: body.confirm === true,
        });
        return NextResponse.json(result.body, { status: result.status });
      }

      const { data: trialRows, error: trialLookupError } = await serviceSupabase.from("subscriptions")
        .select("status,created_at,trial_ends_at").eq("business_id",business.id).eq("signup_trial",true);
      if (trialLookupError) throw trialLookupError;
      if (trialRows?.some((row) =>
        (row.status === "approval_pending" && Date.now() - Date.parse(row.created_at) < 86400000) ||
        (row.trial_ends_at && Date.parse(row.trial_ends_at) > Date.now())
      )) return NextResponse.json({ error: "Completa o disfruta tu prueba antes de contratar otro plan." }, { status: 409 });

      // Ya cobra ese mismo plan: no se abre otra suscripción (cobro doble).
      const { data: billing } = await supabase
        .from("subscriptions")
        .select("id")
        .eq("business_id", business.id)
        .eq("plan", plan)
        .in("status", [...BILLABLE_STATUSES])
        .limit(1);
      if (billing && billing.length > 0) {
        return NextResponse.json(
          { error: `Ya tienes el plan ${plan === "pro" ? "Pro" : "Basic"}` },
          { status: 400 }
        );
      }

      const customId = `${business.id}:${user.id}`;

      const subscription = await createPaypalSubscription(planId!, customId);

      if (subscription.status !== "APPROVAL_PENDING" || !subscription.approveUrl) {
        return NextResponse.json(
          { error: "No se pudo iniciar la suscripción" },
          { status: 500 }
        );
      }

      // Writes to `subscriptions` are only performed with the service role:
      // the plan/status the user ends up with must always be derived from a
      // real PayPal subscription lifecycle (this route, /api/billing/sync and
      // /api/billing/webhook), never from a client-writable RLS policy (see
      // C-1 fix, migration 0017).
      // Keep one current checkout. Closing an account reconciles older rows too;
      // marking one expired here does not change its status at PayPal.
      await serviceSupabase
        .from("subscriptions")
        .update({ status: "expired" })
        .eq("business_id", business.id)
        .eq("status", "approval_pending");

      const { error: insertError } = await serviceSupabase.from("subscriptions").insert({
        business_id: business.id,
        plan,
        status: "approval_pending",
        requires_server_activation: true,
        paypal_subscription_id: subscription.id,
        current_period_start: new Date().toISOString(),
        current_period_end: new Date(
          Date.now() + 30 * 24 * 60 * 60 * 1000
        ).toISOString(),
      });
      if (insertError) throw new Error(insertError.message);

      return NextResponse.json({ approveUrl: subscription.approveUrl });
    } finally {
      try { await releaseAccountOperation(serviceSupabase, user.id, lease); } catch { /* lease expires */ }
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error al iniciar suscripción";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
