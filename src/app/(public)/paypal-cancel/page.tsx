import { createServiceClient } from "@/lib/supabase/server";
import PublicNotice from "@/components/booking/public-notice";

export const dynamic = "force-dynamic";

/**
 * El cliente volvió de PayPal sin pagar: la sesión pendiente se marca
 * `cancelled` (solo si sigue pendiente; nunca toca una completada) y se busca
 * su negocio para ofrecer volver a reservar.
 */
async function cancelSessionAndFindBusiness(sessionId: string | undefined) {
  if (!sessionId || !/^[0-9a-f-]{36}$/i.test(sessionId)) return null;
  try {
    const supabase = createServiceClient();
    await supabase
      .from("payment_sessions")
      .update({ status: "cancelled" })
      .eq("id", sessionId)
      .eq("status", "pending")
      .is("paypal_capture_id", null);
    const { data: session } = await supabase
      .from("payment_sessions")
      .select("business_id, status, paypal_capture_id")
      .eq("id", sessionId)
      .maybeSingle();
    if (!session?.business_id) return null;
    if (session.paypal_capture_id || session.status === "completed") return { checkStatus: true as const };
    const { data: biz } = await supabase
      .from("businesses")
      .select("slug, name")
      .eq("id", session.business_id)
      .maybeSingle();
    return biz?.slug ? { slug: biz.slug as string, name: biz.name as string } : null;
  } catch {
    return null;
  }
}

export default async function PaypalCancelPage({
  searchParams,
}: {
  searchParams: Promise<{ session?: string }>;
}) {
  const params = await searchParams;
  const business = await cancelSessionAndFindBusiness(params.session);

  if (business && "checkStatus" in business) {
    return <PublicNotice tone="neutral" title="Consulta el estado de tu pago"
      description="PayPal ya está procesando esta operación. No vuelvas a pagar antes de consultar el estado."
      actions={[{ href: `/paypal-return?session=${encodeURIComponent(params.session ?? "")}`, label: "Consultar estado", primary: true }]} />;
  }
  return (
    <PublicNotice
      tone="neutral"
      title="Pago cancelado"
      description="No se realizó ningún cobro y tu cita no quedó reservada. Puedes intentar reservar de nuevo cuando quieras."
      actions={
        business
          ? [
              {
                href: `/${business.slug}/book`,
                label: "Reservar de nuevo",
                primary: true,
              },
              { href: `/${business.slug}`, label: "Ver el negocio" },
            ]
          : [{ href: "/", label: "Volver al inicio", primary: true }]
      }
    />
  );
}
