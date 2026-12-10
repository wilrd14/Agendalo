import { NextResponse } from "next/server";
import { acquireAccountOperation, releaseAccountOperation } from "@/lib/account-operation";
import { createClient, createServiceClient } from "@/lib/supabase/server";

/**
 * Descarta el cambio de plan pendiente de aprobación en PayPal. Solo toca
 * filas `approval_pending`: el plan vigente no cambia. En PayPal la
 * suscripción en APPROVAL_PENDING no cobra y caduca sola.
 */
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
      return NextResponse.json({ error: "Negocio no encontrado" }, { status: 400 });
    }

    const service = createServiceClient();
    const lease = await acquireAccountOperation(service, user.id);
    if (!lease) return NextResponse.json({ error: "Hay otra operación de cuenta en curso." }, { status: 409 });
    try {
      // Service role: el cliente con RLS no tiene UPDATE sobre `subscriptions`.
      const { error } = await service
        .from("subscriptions")
        .update({ status: "expired" })
        .eq("business_id", business.id)
        .eq("status", "approval_pending").eq("signup_trial",false);

      if (error) throw new Error(error.message);

      return NextResponse.json({ ok: true });
    } finally {
      try { await releaseAccountOperation(service, user.id, lease); } catch { /* lease expires */ }
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error al descartar el cambio de plan";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
