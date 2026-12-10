import { minutesUntil } from "@/lib/business-time";

/** Horas mínimas de antelación para que el cliente cancele por su cuenta. */
export const CANCEL_MIN_HOURS = 24;

/**
 * Qué puede hacer el cliente con su cita desde el enlace de cancelar:
 * - allowed: está pendiente o confirmada y faltan ≥ 24 h.
 * - too_late: faltan menos de 24 h (hay que escribir al negocio).
 * - past: la hora ya pasó o la cita se completó.
 * - cancelled: ya estaba cancelada.
 */
export type CancellationState = "allowed" | "too_late" | "past" | "cancelled";

export function cancellationState(
  appointment: { status: string; date: string; start_time: string },
  now: { date: string; time: string }
): CancellationState {
  if (appointment.status === "cancelled") return "cancelled";
  if (appointment.status === "completed") return "past";
  const minutes = minutesUntil(appointment.date, appointment.start_time, now);
  if (minutes <= 0) return "past";
  if (appointment.status !== "pending" && appointment.status !== "confirmed") {
    return "past";
  }
  if (minutes < CANCEL_MIN_HOURS * 60) return "too_late";
  return "allowed";
}
