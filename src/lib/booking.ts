import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Lógica de reserva compartida por el camino PayPal (service-payment.ts) y la
 * reserva sin pago online (POST /api/appointments/create). Recibe un cliente
 * con service role: ambos se ejecutan solo en el servidor.
 */

/** Estados que ocupan el horario del negocio. */
export const BLOCKING_STATUSES = ["pending", "confirmed"] as const;

/**
 * True si el negocio ya tiene una cita pendiente o confirmada que se solapa
 * con [startTime, endTime) ese día. El solape es a nivel negocio (no por
 * empleado), igual que en el camino PayPal.
 */
export async function hasOverlappingAppointment(
  supabase: SupabaseClient,
  params: { businessId: string; date: string; startTime: string; endTime: string }
): Promise<boolean> {
  const { data: overlapping } = await supabase
    .from("appointments")
    .select("id")
    .eq("business_id", params.businessId)
    .eq("date", params.date)
    .in("status", [...BLOCKING_STATUSES])
    .lt("start_time", params.endTime)
    .gt("end_time", params.startTime)
    .limit(1);

  return Boolean(overlapping && overlapping.length > 0);
}

/**
 * Devuelve el id del usuario cliente con ese email; si no existe, lo crea con
 * la API de admin (el trigger on_auth_user_created llena public.users).
 * Devuelve null si no se pudo resolver.
 *
 * TODO(seguridad): esto crea una cuenta de usuario real (auth.users) para
 * cualquier email que llegue en una reserva de invitado, sin verificar que su
 * dueño la solicitó, y reutiliza la cuenta de un email ya registrado sin que
 * la persona inicie sesión. Es un riesgo de creación de cuentas no
 * solicitadas; arreglarlo requiere volver appointments.client_id nullable y
 * tocar todo el flujo de clientes.
 */
export async function resolveClientIdByEmail(
  supabase: SupabaseClient,
  rawEmail: string | null | undefined,
  fullName: string | null | undefined
): Promise<string | null> {
  const email = rawEmail?.trim().toLowerCase();
  if (!email) return null;

  const { data: existing } = await supabase
    .from("users")
    .select("id")
    .eq("email", email)
    .maybeSingle();
  if (existing) return existing.id as string;

  const { data: createdUser, error: createUserErr } =
    await supabase.auth.admin.createUser({
      email,
      password: crypto.randomUUID().slice(0, 20),
      email_confirm: true,
      user_metadata: { full_name: fullName ?? "" },
    });
  if (createUserErr || !createdUser.user) {
    if (createUserErr) {
      console.error("resolveClientIdByEmail: createUser failed", createUserErr);
    }
    return null;
  }
  return createdUser.user.id;
}
