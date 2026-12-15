import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { RECEIPT_BUCKET, RECEIPT_LINK_SECONDS } from "@/lib/transfer-receipt";

export const dynamic = "force-dynamic";

/**
 * El dueño abre el comprobante de transferencia de una cita de su negocio.
 * La sesión del dueño verifica la cita (RLS); el bucket es privado, así que
 * el servidor firma un enlace de pocos minutos y redirige a él.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const noStore = { "Cache-Control": "no-store" };
  try {
    const { id } = await params;
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "No autorizado" }, { status: 401, headers: noStore });

    const { data: business } = await supabase
      .from("businesses")
      .select("id")
      .eq("owner_id", user.id)
      .maybeSingle();
    if (!business) {
      return NextResponse.json({ error: "Negocio no encontrado" }, { status: 403, headers: noStore });
    }

    const { data: appointment } = await supabase
      .from("appointments")
      .select("id, transfer_receipt_path")
      .eq("id", id)
      .eq("business_id", business.id)
      .maybeSingle();
    const path = appointment?.transfer_receipt_path as string | null | undefined;
    // La ruta siempre empieza por el negocio dueño (ver receiptPath).
    if (!path || !path.startsWith(`${business.id}/`)) {
      return NextResponse.json({ error: "Esta cita no tiene comprobante" }, { status: 404, headers: noStore });
    }

    const admin = createServiceClient();
    const { data: signed, error } = await admin.storage
      .from(RECEIPT_BUCKET)
      .createSignedUrl(path, RECEIPT_LINK_SECONDS);
    if (error || !signed?.signedUrl) {
      console.error("panel/receipt: sign failed", error?.message);
      return NextResponse.json({ error: "No se pudo abrir el comprobante" }, { status: 500, headers: noStore });
    }

    return NextResponse.redirect(signed.signedUrl, { status: 302, headers: noStore });
  } catch (err) {
    console.error("panel/receipt", err);
    return NextResponse.json({ error: "No se pudo abrir el comprobante" }, { status: 500, headers: noStore });
  }
}
