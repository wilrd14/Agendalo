import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { mapPaddleSubscription, verifyPaddleSignature, type PaddleSubscription } from "@/lib/paddle";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  // El cuerpo crudo: la firma se calcula sobre los bytes exactos que envió Paddle.
  const rawBody = await req.text();
  const ok = await verifyPaddleSignature(
    rawBody,
    req.headers.get("paddle-signature"),
    process.env.PADDLE_WEBHOOK_SECRET ?? ""
  );
  if (!ok) return NextResponse.json({ error: "Invalid signature" }, { status: 400 });

  try {
    const event: { event_type: string; data: PaddleSubscription } = JSON.parse(rawBody);
    if (!event.event_type?.startsWith("subscription.")) return NextResponse.json({ received: true });

    const sub = event.data;
    const supabase = createServiceClient();
    const next = mapPaddleSubscription(sub);

    // Los eventos de subscription.* traen el estado completo: reaplicarlos es idempotente.
    const { data: updated, error } = await supabase
      .from("subscriptions")
      .update(next)
      .eq("paddle_subscription_id", sub.id)
      .select("id");
    if (error) throw error;
    if (updated.length > 0) return NextResponse.json({ received: true });

    // Suscripción nueva de un alta: el negocio aún no existe, se guarda para
    // que complete_business_onboarding la convierta en suscripción.
    const owner = sub.custom_data?.owner_id;
    const plan = sub.custom_data?.plan;
    if (!owner || (plan !== "basic" && plan !== "pro") || next.status !== "active") {
      return NextResponse.json({ received: true });
    }
    const { data: business, error: businessError } = await supabase
      .from("businesses").select("id").eq("owner_id", owner).maybeSingle();
    if (businessError) throw businessError;
    if (business) return NextResponse.json({ received: true }); // shortcut: cambio de plan desde Facturación, aún sin Paddle.

    const { data: prev, error: prevError } = await supabase
      .from("onboarding_trial_checkouts").select("paddle_subscription_id").eq("owner_id", owner).maybeSingle();
    if (prevError) throw prevError;
    if (prev?.paddle_subscription_id === sub.id) return NextResponse.json({ received: true });

    const now = new Date().toISOString();
    const { error: upsertError } = await supabase.from("onboarding_trial_checkouts").upsert({
      owner_id: owner,
      plan,
      paddle_subscription_id: sub.id,
      paypal_subscription_id: null,
      approval_url: null,
      trial_ends_at: "trial_ends_at" in next ? next.trial_ends_at : null,
      created_at: now,
      approved_at: now,
    });
    if (upsertError) throw upsertError;
    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("Paddle webhook processing error:", err);
    return NextResponse.json({ error: "Webhook processing error" }, { status: 503 });
  }
}
