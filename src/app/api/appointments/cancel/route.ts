import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/server";
import { getClientIp, isRateLimited } from "@/lib/rate-limit";
import { nowInTimezone } from "@/lib/business-time";
import { cancellationState } from "@/lib/cancellation";
import { sendCancellationEmail } from "@/lib/appointment-emails";

export const dynamic = "force-dynamic";

/**
 * Cancelación de una cita por el cliente con el enlace del correo
 * (/cancelar/[token]). El token es la única credencial: se valida aquí con
 * service role, nunca desde el navegador.
 */

const RATE_LIMIT = { limit: 10, windowMinutes: 10 };

const bodySchema = z.object({
  token: z.string().trim().min(16).max(100),
  reason: z.string().trim().max(500).optional(),
});

const MESSAGES = {
  cancelled: "Esta cita ya estaba cancelada.",
  past: "Esta cita ya pasó, no se puede cancelar.",
  too_late:
    "Faltan menos de 24 horas para tu cita. Para cancelarla, escribe al negocio.",
} as const;

function jsonError(error: string, status: number, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error, ...extra }, { status });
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
      return jsonError("Enlace de cancelación inválido.", 400);
    }
    const { token, reason } = parsed.data;

    const supabase = createServiceClient();

    const limited = await isRateLimited(
      supabase,
      "appointments/cancel",
      getClientIp(req),
      RATE_LIMIT
    );
    if (limited) {
      return jsonError("Demasiados intentos. Intenta de nuevo en unos minutos.", 429);
    }

    const { data: appointment } = await supabase
      .from("appointments")
      .select("id, status, date, start_time, businesses(timezone)")
      .eq("cancel_token", token)
      .maybeSingle();
    if (!appointment) {
      return jsonError("No encontramos esta cita.", 404);
    }

    const business = Array.isArray(appointment.businesses)
      ? appointment.businesses[0]
      : appointment.businesses;
    const state = cancellationState(
      appointment as { status: string; date: string; start_time: string },
      nowInTimezone((business as { timezone?: string | null } | null)?.timezone)
    );
    if (state !== "allowed") {
      return jsonError(MESSAGES[state], 409, { state });
    }

    // El filtro por estado evita pisar una cita que cambió entre la lectura
    // y la escritura (p. ej. el dueño la canceló o completó).
    const { data: updated, error: updateError } = await supabase
      .from("appointments")
      .update({ status: "cancelled", cancellation_reason: reason || null })
      .eq("id", appointment.id)
      .in("status", ["pending", "confirmed"])
      .select("id")
      .maybeSingle();

    if (updateError || !updated) {
      const errorId = Date.now().toString(36);
      console.error(`appointments/cancel: update failed [${errorId}]`, updateError);
      return jsonError(`No se pudo cancelar la cita, intenta de nuevo. (ref: ${errorId})`, 500);
    }

    await sendCancellationEmail(supabase, appointment.id as string, reason || null);

    return NextResponse.json({ ok: true, state: "cancelled" });
  } catch (err) {
    const errorId = Date.now().toString(36);
    console.error(`appointments/cancel: unhandled error [${errorId}]`, err);
    return jsonError(`No se pudo cancelar la cita, intenta de nuevo. (ref: ${errorId})`, 500);
  }
}
