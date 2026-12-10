/**
 * Reglas del panel del dueño sobre una cita: cuánto se ha cobrado, qué
 * saldo queda y qué cambios de estado tienen sentido. Las usa la vista
 * (para ofrecer o no cada botón) y el servidor (para validar de nuevo).
 */

export type AppointmentStatus = "pending" | "confirmed" | "cancelled" | "completed";
export type DepositStatus = "unpaid" | "paid" | "refunded";

export interface PaymentForBalance {
  amount: number | string;
  currency: string;
  status: string;
  is_deposit: boolean | null;
}

export interface AppointmentForBalance {
  deposit_amount: number | string | null;
  services: { price: number | string | null; currency: string | null } | null;
  payments?: PaymentForBalance[] | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Lo cobrado en la moneda del servicio. Los pagos de PayPal se guardan en USD
 * aunque el servicio esté en DOP, así que no se suman tal cual:
 * - un depósito en otra moneda vale el `deposit_amount` (en moneda local);
 * - un pago completo en otra moneda cubre el precio entero.
 * Solo cuentan los pagos `completed` (un depósito reembolsado ya no suma).
 */
export function paidInServiceCurrency(appt: AppointmentForBalance): number {
  const price = Number(appt.services?.price ?? 0);
  const currency = (appt.services?.currency || "DOP").toUpperCase();
  let paid = 0;
  for (const p of appt.payments ?? []) {
    if (p.status !== "completed") continue;
    if ((p.currency || "").toUpperCase() === currency) {
      paid += Number(p.amount) || 0;
    } else if (p.is_deposit) {
      paid += Number(appt.deposit_amount) || 0;
    } else {
      paid += price;
    }
  }
  return round2(paid);
}

/** Saldo pendiente: precio − lo cobrado, nunca negativo. */
export function balanceDue(appt: AppointmentForBalance): number {
  const price = Number(appt.services?.price ?? 0);
  return Math.max(0, round2(price - paidInServiceCurrency(appt)));
}

/** Pagada por completo: tiene precio y no queda saldo. */
export function isFullyPaid(appt: AppointmentForBalance): boolean {
  const price = Number(appt.services?.price ?? 0);
  return price > 0 && balanceDue(appt) === 0;
}

export interface BusinessNow {
  /** "YYYY-MM-DD" en la zona del negocio */
  date: string;
  /** "HH:MM" en la zona del negocio */
  time: string;
}

/** La hora de inicio ya pasó (comparado en la zona horaria del negocio). */
export function hasStarted(
  appt: { date: string; start_time: string },
  now: BusinessNow
): boolean {
  const start = (appt.start_time ?? "").slice(0, 5);
  return appt.date < now.date || (appt.date === now.date && start <= now.time);
}

/** «Completar»: solo una cita confirmada cuya hora de inicio ya pasó. */
export function canComplete(
  appt: { status: AppointmentStatus; date: string; start_time: string },
  now: BusinessNow
): boolean {
  return appt.status === "confirmed" && hasStarted(appt, now);
}

/**
 * «Reactivar como pendiente»: solo citas completadas o canceladas que aún no
 * empiezan, y nunca una cancelada cuyo depósito ya se reembolsó.
 */
export function canReactivate(
  appt: {
    status: AppointmentStatus;
    date: string;
    start_time: string;
    deposit_status: DepositStatus | null;
  },
  now: BusinessNow
): boolean {
  if (appt.status !== "cancelled" && appt.status !== "completed") return false;
  if (hasStarted(appt, now)) return false;
  if (appt.status === "cancelled" && appt.deposit_status === "refunded") return false;
  return true;
}
