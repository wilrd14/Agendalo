import type { SupabaseClient } from "@supabase/supabase-js";
import {
  effectiveAvailability,
  pickFreeEmployee,
} from "@/lib/availability";
import {
  EMPLOYEE_LIMITS,
  getActiveBusinessPlan,
  isProPlan,
  type BusinessPlan,
} from "@/lib/plans";

/**
 * Lógica de reserva compartida por el camino PayPal (service-payment.ts) y la
 * reserva sin pago online (POST /api/appointments/create). Recibe un cliente
 * con service role: ambos se ejecutan solo en el servidor.
 */

/** Estados que ocupan el horario del negocio. */
export const BLOCKING_STATUSES = ["pending", "confirmed"] as const;

export interface BookableEmployee {
  id: string;
  name: string;
  specialty: string | null;
  created_at: string | null;
}

/** Cuántos empleados se pueden reservar con el plan (sin plan: Basic). */
export function employeeLimitFor(plan: BusinessPlan): number {
  return EMPLOYEE_LIMITS[plan === "pro" ? "pro" : "basic"];
}

/**
 * True si ya hay una cita pendiente o confirmada que se solapa con
 * [startTime, endTime) ese día y que ocupa a quien se reserva:
 * - Con empleado: solo las citas de ese empleado. Las citas sin empleado no lo
 *   bloquean (mismo criterio que el constraint de la migración 0024).
 * - Sin empleado (negocio sin empleados): cualquier cita del negocio, como
 *   antes. Es algo más estricto que la base (que solo enfrenta citas sin
 *   empleado entre sí), a propósito: un negocio sin equipo atiende una cita a
 *   la vez.
 */
export async function hasOverlappingAppointment(
  supabase: SupabaseClient,
  params: {
    businessId: string;
    /** Empleado de la cita (null = negocio sin empleados). */
    employeeId?: string | null;
    date: string;
    startTime: string;
    endTime: string;
    /** Cita a ignorar (al mover una cita existente). */
    excludeAppointmentId?: string | null;
  }
): Promise<boolean> {
  let query = supabase
    .from("appointments")
    .select("id")
    .eq("business_id", params.businessId)
    .eq("date", params.date)
    .in("status", [...BLOCKING_STATUSES])
    .lt("start_time", params.endTime)
    .gt("end_time", params.startTime);
  if (params.employeeId) query = query.eq("employee_id", params.employeeId);
  if (params.excludeAppointmentId) query = query.neq("id", params.excludeAppointmentId);

  const { data: overlapping } = await query.limit(1);
  return Boolean(overlapping && overlapping.length > 0);
}

/**
 * Empleados que se pueden reservar: activos, del negocio y dentro del límite
 * del plan (los primeros EMPLOYEE_LIMITS[plan] por antigüedad; sin plan, el
 * límite de Basic). Ordenados del más antiguo al más nuevo.
 */
export async function getBookableEmployees(
  supabase: SupabaseClient,
  businessId: string,
  plan?: BusinessPlan
): Promise<BookableEmployee[]> {
  const resolvedPlan = plan === undefined ? await getActiveBusinessPlan(supabase, businessId) : plan;
  const { data } = await supabase
    .from("employees")
    .select("id, name, specialty, created_at")
    .eq("business_id", businessId)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(employeeLimitFor(resolvedPlan));
  return (data ?? []) as BookableEmployee[];
}

export type SlotResolution =
  /** Se puede reservar con este empleado (null = negocio sin empleados). */
  | { ok: true; employeeId: string | null; autoAssigned: boolean }
  /** Nadie está libre en esa franja (o el empleado elegido está ocupado). */
  | { ok: false; reason: "taken" }
  /** El empleado elegido no existe, no está activo o pasa del límite del plan. */
  | { ok: false; reason: "employee" };

/**
 * Decide con quién va la cita en [startTime, endTime):
 * - Con empleado elegido: debe ser reservable y estar libre.
 * - «Quien esté disponible» en un negocio con empleados: se asigna uno libre
 *   que trabaje en esa franja (ver pickFreeEmployee).
 * - Negocio sin empleados: la regla por negocio.
 * No revisa el horario cuando hay empleado elegido o no hay empleados (las
 * rutas lo validan aparte); en la asignación automática sí, por empleado.
 */
export async function resolveSlotEmployee(
  supabase: SupabaseClient,
  params: {
    businessId: string;
    employeeId?: string | null;
    date: string;
    startTime: string;
    endTime: string;
    /** Ya calculados por el llamador (evita repetir consultas). */
    plan?: BusinessPlan;
    employees?: BookableEmployee[];
  }
): Promise<SlotResolution> {
  const plan =
    params.plan !== undefined
      ? params.plan
      : await getActiveBusinessPlan(supabase, params.businessId);
  const employees =
    params.employees ?? (await getBookableEmployees(supabase, params.businessId, plan));

  if (params.employeeId) {
    if (!employees.some((e) => e.id === params.employeeId)) {
      return { ok: false, reason: "employee" };
    }
    const taken = await hasOverlappingAppointment(supabase, {
      businessId: params.businessId,
      employeeId: params.employeeId,
      date: params.date,
      startTime: params.startTime,
      endTime: params.endTime,
    });
    return taken
      ? { ok: false, reason: "taken" }
      : { ok: true, employeeId: params.employeeId, autoAssigned: false };
  }

  if (employees.length === 0) {
    const taken = await hasOverlappingAppointment(supabase, {
      businessId: params.businessId,
      employeeId: null,
      date: params.date,
      startTime: params.startTime,
      endTime: params.endTime,
    });
    return taken
      ? { ok: false, reason: "taken" }
      : { ok: true, employeeId: null, autoAssigned: false };
  }

  // Toda la semana de horarios: applicableWindows necesita saber si cada
  // empleado tiene horario propio en algún día.
  const [{ data: availability }, { data: appointments }] = await Promise.all([
    supabase
      .from("availability")
      .select("day_of_week, start_time, end_time, employee_id")
      .eq("business_id", params.businessId)
      .eq("is_active", true),
    supabase
      .from("appointments")
      .select("start_time, end_time, employee_id")
      .eq("business_id", params.businessId)
      .eq("date", params.date)
      .in("status", [...BLOCKING_STATUSES]),
  ]);

  const employeeId = pickFreeEmployee({
    employees,
    availability: effectiveAvailability(availability ?? [], isProPlan(plan)),
    date: params.date,
    start: params.startTime,
    end: params.endTime,
    busy: (appointments ?? []).map((a) => ({
      start: String(a.start_time),
      end: String(a.end_time),
      employee_id: (a.employee_id as string | null) ?? null,
    })),
  });
  return employeeId
    ? { ok: true, employeeId, autoAssigned: true }
    : { ok: false, reason: "taken" };
}

/**
 * Guarda el teléfono que el cliente escribió al reservar en users.phone, solo
 * si aún no tiene uno (nunca pisa el que ya tenía). Best-effort: no lanza.
 */
export async function saveClientPhoneIfEmpty(
  supabase: SupabaseClient,
  clientId: string,
  rawPhone: string | null | undefined
): Promise<void> {
  const phone = rawPhone?.trim();
  if (!phone) return;
  try {
    const { error } = await supabase
      .from("users")
      .update({ phone })
      .eq("id", clientId)
      .or("phone.is.null,phone.eq.");
    if (error) console.error("saveClientPhoneIfEmpty failed", error);
  } catch (err) {
    console.error("saveClientPhoneIfEmpty failed", err);
  }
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
