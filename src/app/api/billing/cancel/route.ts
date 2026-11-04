import { NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { BILLABLE_STATUSES, cancelSubscriptionRow } from "@/lib/subscriptions";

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

    // Puede haber más de una vigente (un cambio de plan que aún no se
    // limpió): cancelar es dejar de cobrar, así que se dan de baja todas.
    const { data: subs } = await supabase
      .from("subscriptions")
      .select("id, paypal_subscription_id")
      .eq("business_id", business.id)
      .in("status", [...BILLABLE_STATUSES]);

    const billable = (subs ?? []).filter((s) => s.paypal_subscription_id);
    if (billable.length === 0) {
      return NextResponse.json(
        { error: "No hay suscripción activa para cancelar" },
        { status: 400 }
      );
    }

    // Write with the service role: the RLS-enforced client no longer has
    // UPDATE access on `subscriptions` (see C-1 fix, migration 0017).
    const service = createServiceClient();
    let failed = 0;
    for (const sub of billable) {
      const ok = await cancelSubscriptionRow(service, sub, "Cancelado por el usuario");
      if (!ok) failed++;
    }

    if (failed > 0) {
      return NextResponse.json(
        { error: "No se pudo cancelar la suscripción en PayPal, intenta de nuevo." },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error al cancelar suscripción";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
