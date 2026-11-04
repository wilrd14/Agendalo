import { createServiceClient } from "@/lib/supabase/server";
import PublicNotice from "@/components/booking/public-notice";

export const dynamic = "force-dynamic";

/**
 * Busca el negocio de la sesión de pago para ofrecer volver a su reserva.
 * Solo lectura: no cambia el estado de la sesión.
 */
async function businessForSession(sessionId: string | undefined) {
  if (!sessionId) return null;
  try {
    const supabase = createServiceClient();
    const { data: session } = await supabase
      .from("payment_sessions")
      .select("business_id")
      .eq("id", sessionId)
      .maybeSingle();
    if (!session?.business_id) return null;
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
  const business = await businessForSession(params.session);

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
