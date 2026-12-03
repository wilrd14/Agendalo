import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { randomUUID } from "crypto";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { getClientIp, isRateLimited } from "@/lib/rate-limit";
import { nowInTimezone } from "@/lib/business-time";
import {
  applicableWindows,
  dayOfWeekFromDateString,
  effectiveAvailability,
  isPastSlot,
  isWithinWindows,
  minutesToTime,
  toMinutes,
} from "@/lib/availability";
import { hasBusinessBookingAccess } from "@/lib/signup-trial";
import { getActiveBusinessPlan, isProPlan } from "@/lib/plans";
import {
  getBookableEmployees,
  resolveSlotEmployee,
  resolveClientIdByEmail,
  saveClientPhoneIfEmpty,
} from "@/lib/booking";
import { sendBookingEmail } from "@/lib/appointment-emails";

export const dynamic = "force-dynamic";

/**
 * Reserva pública sin pago online (transferencia o pago en el negocio).
 * Antes el navegador insertaba la cita directamente, sin validar nada; ahora
 * todo se valida aquí con service role: servicio, empleado, hora pasada,
 * horario y solape (por empleado). Con «Quien esté disponible» en un negocio
 * con empleados, el servidor asigna uno libre. La duración y la hora de fin
 * se calculan en el servidor.
 */

const RATE_LIMIT = { limit: 10, windowMinutes: 10 };

const SLOT_TAKEN = "Ese horario ya no está disponible, elige otro.";

const bodySchema = z.object({
  businessId: z.string().uuid(),
  serviceId: z.string().uuid(),
  employeeId: z.string().uuid().nullish(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida"),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, "Hora inválida"),
  clientName: z.string().trim().min(1).max(200),
  clientEmail: z.string().trim().email().max(320),
  clientPhone: z.string().max(60).optional(),
  notes: z.string().max(2000).optional(),
});

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

function genericError(prefix: string, err: unknown): string {
  const errorId = Date.now().toString(36);
  console.error(`${prefix} [${errorId}]`, err);
  return `No se pudo reservar la cita, intenta de nuevo. (ref: ${errorId})`;
}

/** Usuario con sesión (cookie), si lo hay. Nunca lanza. */
async function getSessionUser() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user ?? null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  try {
    let json: unknown;
    try {
      json = await req.json();
    } catch {
      return jsonError("Datos inválidos", 400);
    }
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return jsonError("Revisa los datos de la reserva e intenta de nuevo.", 400);
    }
    const body = parsed.data;

    const supabase = createServiceClient();

    const limited = await isRateLimited(
      supabase,
      "appointments/create",
      getClientIp(req),
      RATE_LIMIT
    );
    if (limited) {
      return jsonError("Demasiados intentos. Intenta de nuevo en unos minutos.", 429);
    }

    const { data: business } = await supabase
      .from("businesses")
      .select("id, timezone, signup_trial_required")
      .eq("id", body.businessId)
      .maybeSingle();
    if (!business) {
      return jsonError("Este negocio no existe.", 404);
    }

    if (business.signup_trial_required && !await hasBusinessBookingAccess(supabase, body.businessId)) {
      return jsonError("Este negocio no está recibiendo reservas en línea.", 403);
    }

    // El servicio debe pertenecer al negocio y estar activo. La duración sale
    // de aquí, nunca del cliente.
    const { data: service } = await supabase
      .from("services")
      .select("id, duration_minutes")
      .eq("id", body.serviceId)
      .eq("business_id", body.businessId)
      .eq("is_active", true)
      .maybeSingle();
    const duration = Number(service?.duration_minutes);
    if (!service || !(duration > 0)) {
      return jsonError("Ese servicio no está disponible.", 400);
    }

    // Empleados reservables: activos y dentro del límite del plan.
    const plan = await getActiveBusinessPlan(supabase, body.businessId);
    const employees = await getBookableEmployees(supabase, body.businessId, plan);

    const requestedEmployeeId = body.employeeId ?? null;
    if (requestedEmployeeId && !employees.some((e) => e.id === requestedEmployeeId)) {
      return jsonError("Esa persona no está disponible para reservar.", 400);
    }

    const startMinutes = toMinutes(body.startTime);
    if (Number.isNaN(startMinutes)) {
      return jsonError("Revisa los datos de la reserva e intenta de nuevo.", 400);
    }

    if (isPastSlot(body.date, body.startTime, nowInTimezone(business.timezone))) {
      return jsonError("Esa hora ya pasó, elige otra.", 400);
    }

    const endTime = minutesToTime(startMinutes + duration);

    // «Quien esté disponible» con equipo: el horario se valida por empleado
    // al asignar. Con empleado elegido o sin equipo, aquí.
    const autoAssign = !requestedEmployeeId && employees.length > 0;
    if (!autoAssign) {
      const dayOfWeek = dayOfWeekFromDateString(body.date);
      // Toda la semana: applicableWindows necesita saber si el empleado tiene
      // horario propio en algún día.
      const { data: availability } = await supabase
        .from("availability")
        .select("day_of_week, start_time, end_time, employee_id")
        .eq("business_id", body.businessId)
        .eq("is_active", true);
      const windows = applicableWindows(
        effectiveAvailability(availability ?? [], isProPlan(plan)),
        dayOfWeek,
        requestedEmployeeId
      );
      if (!isWithinWindows(windows, body.startTime, endTime)) {
        return jsonError("Esa hora está fuera del horario del negocio, elige otra.", 400);
      }
    }

    // Solape por empleado; con «Quien esté disponible» se asigna uno libre
    // (menos citas ese día y, en empate, el más antiguo).
    const slot = await resolveSlotEmployee(supabase, {
      businessId: body.businessId,
      employeeId: requestedEmployeeId,
      date: body.date,
      startTime: body.startTime,
      endTime,
      plan,
      employees,
    });
    if (!slot.ok) {
      return slot.reason === "employee"
        ? jsonError("Esa persona no está disponible para reservar.", 400)
        : jsonError(SLOT_TAKEN, 409);
    }
    const employeeId = slot.employeeId;

    // A signed-in booking belongs only to the caller's verified account.
    // Never fall back to a different profile based on a form email.
    const sessionUser = await getSessionUser();
    if (sessionUser && (!sessionUser.email_confirmed_at ||
        sessionUser.email?.trim().toLowerCase() !== body.clientEmail.toLowerCase())) {
      return jsonError("Reserva con el correo verificado de tu cuenta.", 403);
    }

    // Keep legacy guest booking association until contacts are captured in
    // the booking itself; a guest cannot change any global client profile.
    const clientId = sessionUser?.id ??
      (await resolveClientIdByEmail(supabase, body.clientEmail, body.clientName));
    if (!clientId) {
      return jsonError(genericError("appointments/create: client not resolved", null), 500);
    }

    const { data: appointment, error: insertError } = await supabase
      .from("appointments")
      .insert({
        business_id: body.businessId,
        service_id: service.id,
        employee_id: employeeId,
        client_id: clientId,
        date: body.date,
        start_time: body.startTime,
        end_time: endTime,
        status: "pending",
        notes: body.notes || null,
        cancel_token: randomUUID(),
      })
      .select("id, cancel_token")
      .single();

    if (insertError || !appointment) {
      // 23P01: el exclusion constraint por empleado (migración 0024): dos
      // reservas a la vez que pasaron el chequeo de solape.
      if (insertError?.code === "23P01") {
        return jsonError(SLOT_TAKEN, 409);
      }
      return jsonError(genericError("appointments/create: insert failed", insertError), 500);
    }

    if (sessionUser) {
      await saveClientPhoneIfEmpty(supabase, sessionUser.id, body.clientPhone);
    }

    // Correo «Recibimos tu reserva» (best-effort): destinatario y contenido
    // salen de la cita guardada, no del navegador.
    await sendBookingEmail(supabase, appointment.id, { kind: "pending" });

    return NextResponse.json(
      {
        id: appointment.id,
        cancelToken: appointment.cancel_token,
        date: body.date,
        startTime: body.startTime,
        endTime,
      },
      { status: 201 }
    );
  } catch (err) {
    return jsonError(genericError("appointments/create: unhandled error", err), 500);
  }
}
