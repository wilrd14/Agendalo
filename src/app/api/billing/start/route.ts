import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import {
  createPaypalSubscription,
  PAYPAL_PLANS,
} from "@/lib/paypal";
import { BILLABLE_STATUSES } from "@/lib/subscriptions";

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const body: { plan?: string } = await req.json();
    const plan = body.plan as "basic" | "pro";

    if (plan !== "basic" && plan !== "pro") {
      return NextResponse.json({ error: "Plan inválido" }, { status: 400 });
    }

    const planId = PAYPAL_PLANS[plan];
    if (!planId) {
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

    const subscription = await createPaypalSubscription(planId, customId);

    if (subscription.status !== "APPROVAL_PENDING" && !subscription.approveUrl) {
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
    const serviceSupabase = createServiceClient();

    // Solo puede haber un cambio de plan pendiente: el nuevo reemplaza a
    // cualquier anterior (que en PayPal sigue en APPROVAL_PENDING, sin
    // cobrar, y caduca solo). Así el plazo de 24 h cuenta desde este intento.
    await serviceSupabase
      .from("subscriptions")
      .update({ status: "expired" })
      .eq("business_id", business.id)
      .eq("status", "approval_pending");

    const { error: insertError } = await serviceSupabase.from("subscriptions").insert({
      business_id: business.id,
      plan,
      status: "approval_pending",
      paypal_subscription_id: subscription.id,
      current_period_start: new Date().toISOString(),
      current_period_end: new Date(
        Date.now() + 30 * 24 * 60 * 60 * 1000
      ).toISOString(),
    });
    if (insertError) throw new Error(insertError.message);

    return NextResponse.json({ approveUrl: subscription.approveUrl });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error al iniciar suscripción";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
