import { notFound } from "next/navigation";
import { createServiceClient } from "@/lib/supabase/server";
import { formatTime, nowInTimezone } from "@/lib/business-time";
import { cancellationState } from "@/lib/cancellation";
import CancelAppointment, {
  type CancelPoster,
} from "@/components/booking/cancel-appointment";

export const dynamic = "force-dynamic";

type One<T> = T | T[] | null;
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

/**
 * Enlace de cancelar del correo. El cliente anónimo no puede leer la cita
 * por RLS, así que se lee aquí con service role por el token y solo se pasan
 * al navegador los datos del afiche (nada de ids ni datos del cliente).
 */
export default async function CancelPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!token || token.length < 16 || token.length > 100) notFound();

  const supabase = createServiceClient();
  const { data: appointment } = await supabase
    .from("appointments")
    .select(
      "status, date, start_time, end_time, services(name), businesses(name, slug, phone, timezone)"
    )
    .eq("cancel_token", token)
    .maybeSingle();

  if (!appointment) notFound();

  const service = one(appointment.services as One<{ name: string }>);
  const business = one(
    appointment.businesses as One<{
      name: string;
      slug: string | null;
      phone: string | null;
      timezone: string | null;
    }>
  );

  const poster: CancelPoster = {
    serviceName: service?.name ?? "Servicio",
    businessName: business?.name ?? "el negocio",
    businessSlug: business?.slug ?? null,
    businessPhone: business?.phone ?? null,
    date: appointment.date as string,
    startTime: formatTime(appointment.start_time as string),
    endTime: formatTime(appointment.end_time as string),
  };

  const state = cancellationState(
    appointment as { status: string; date: string; start_time: string },
    nowInTimezone(business?.timezone)
  );

  return <CancelAppointment token={token} poster={poster} initialState={state} />;
}
