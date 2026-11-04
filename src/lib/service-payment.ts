import { createServiceClient } from "@/lib/supabase/server";
import { capturePaypalOrder } from "@/lib/paypal";
import { isPastSlot } from "@/lib/availability";
import { nowInTimezone } from "@/lib/business-time";
import {
  resolveSlotEmployee,
  resolveClientIdByEmail,
  saveClientPhoneIfEmpty,
} from "@/lib/booking";
import { sendBookingEmail } from "@/lib/appointment-emails";

export interface CaptureResult {
  success: boolean;
  alreadyCompleted?: boolean;
  error?: string;
  appointmentId?: string;
  paidAmount?: number;
  /** True when the captured payment was a deposit, not the full service price. */
  isDeposit?: boolean;
}

function genericError(prefix: string, err: unknown): string {
  const errorId = Date.now().toString(36);
  console.error(`${prefix} [${errorId}]`, err);
  return `No se pudo procesar el pago, intenta de nuevo. (ref: ${errorId})`;
}

/**
 * Captures a PayPal order and finalizes the booking (appointment + payment).
 * Idempotent: calling twice with a session already 'completed' is a no-op.
 */
export async function finalizePaypalPayment(
  sessionId: string,
  orderId: string
): Promise<CaptureResult> {
  const supabase = createServiceClient();

  const { data: session, error: sessionError } = await supabase
    .from("payment_sessions")
    .select("*")
    .eq("id", sessionId)
    .maybeSingle();

  if (sessionError || !session) {
    return { success: false, error: "Sesión de pago no encontrada" };
  }

  if (session.status === "completed") {
    return {
      success: true,
      alreadyCompleted: true,
      isDeposit: session.session_type === "deposit",
    };
  }

  // El cliente volvió de PayPal sin pagar (/paypal-cancel): esa sesión ya no
  // se puede cobrar.
  if (session.status === "cancelled") {
    return { success: false, error: "Este pago se canceló. Vuelve a reservar." };
  }

  // M-1: this must always be a strict equality check. Leaving the session's
  // paypal_order_id nullable-and-unchecked would let a caller supply *any*
  // orderId for a session that hasn't stored one yet.
  if (session.paypal_order_id !== orderId) {
    return { success: false, error: "Orden de pago no coincide con la sesión" };
  }

  // M-5: reject expired checkout sessions before attempting to capture.
  if (session.expires_at && new Date(session.expires_at) < new Date()) {
    return { success: false, error: "La sesión de pago expiró" };
  }

  // Zona horaria del negocio: decide si la cita ya pasó (el servidor corre
  // en UTC).
  const { data: business } = await supabase
    .from("businesses")
    .select("name, timezone")
    .eq("id", session.business_id)
    .maybeSingle();

  // M-4: don't allow booking a slot that has already passed, measured in the
  // business' timezone (not the server's).
  if (
    isPastSlot(
      session.appointment_date,
      session.start_time,
      nowInTimezone(business?.timezone)
    )
  ) {
    return { success: false, error: "La fecha de la cita ya pasó" };
  }

  // Empleado elegido al reservar (migración 0022). Sesiones antiguas o con
  // «Quien esté disponible» no lo tienen: entonces se asigna aquí, justo
  // antes de cobrar, un empleado libre en esa franja (menos citas ese día y,
  // en empate, el más antiguo). Negocio sin empleados: regla por negocio.
  // M-4: si nadie está libre (o el elegido ya está ocupado) no se cobra. El
  // exclusion constraint de la migración 0024 lo garantiza en la base.
  const slot = await resolveSlotEmployee(supabase, {
    businessId: session.business_id,
    employeeId: session.employee_id ?? null,
    date: session.appointment_date,
    startTime: session.start_time,
    endTime: session.end_time,
  });

  if (!slot.ok) {
    return {
      success: false,
      error:
        slot.reason === "employee"
          ? "Esa persona ya no está disponible para reservar. Elige otra."
          : "Ese horario ya no está disponible, elige otro.",
    };
  }
  const employeeId = slot.employeeId;

  let capture;
  try {
    capture = await capturePaypalOrder(orderId);
  } catch (err) {
    return {
      success: false,
      error: genericError("finalizePaypalPayment: capture failed", err),
    };
  }

  if (capture.status !== "COMPLETED") {
    return { success: false, error: "El pago no se completó" };
  }

  // Resolve the client user by email (create if needed with service role).
  // Ver el TODO(seguridad) en resolveClientIdByEmail.
  const clientId = await resolveClientIdByEmail(
    supabase,
    session.client_email,
    session.client_name
  );
  if (clientId) {
    await saveClientPhoneIfEmpty(supabase, clientId, session.client_phone);
  }

  // Sesiones creadas antes de esta migración no tienen session_type; se
  // tratan como pago completo ('full').
  const isDeposit = session.session_type === "deposit";
  // amount_dop guarda el monto en la moneda local del negocio: el precio
  // completo del servicio en sesiones 'full', o el monto del depósito en
  // sesiones 'deposit'. El registro en `payments` (más abajo) guarda el
  // monto realmente capturado por PayPal en USD.
  const amountLocal = Number(session.amount_dop);

  // Insert appointment
  const { data: appointment, error: apptError } = await supabase
    .from("appointments")
    .insert({
      business_id: session.business_id,
      service_id: session.service_id,
      employee_id: employeeId,
      client_id: clientId,
      date: session.appointment_date,
      start_time: session.start_time,
      end_time: session.end_time,
      status: "confirmed",
      notes: session.notes,
      cancel_token: session.cancel_token,
      ...(isDeposit
        ? { deposit_amount: amountLocal, deposit_status: "paid" as const }
        : {}),
    })
    .select("id")
    .single();

  if (apptError || !appointment) {
    // M-2 (best-effort, no automatic refund): the PayPal payment was
    // already captured but we couldn't persist the appointment. Mark the
    // session as failed with a note so the business owner can reconcile
    // manually (refund via PayPal dashboard if appropriate), and log
    // loudly so this is easy to find in server logs.
    console.error(
      `finalizePaypalPayment: captured payment but appointment insert failed. ` +
        `orderId=${orderId} sessionId=${session.id} captureId=${capture.captureId}`,
      apptError
    );
    await supabase
      .from("payment_sessions")
      .update({
        status: "failed",
        paypal_capture_id: capture.captureId,
      })
      .eq("id", session.id);

    return {
      success: false,
      error: genericError("finalizePaypalPayment: appointment insert failed", apptError),
    };
  }

  // Insert completed payment (USD, paypal)
  const paypalTxnId = capture.captureId;
  const paidUsd = Number(capture.amount.value ?? session.amount_usd);
  await supabase.from("payments").insert({
    business_id: session.business_id,
    appointment_id: appointment.id,
    amount: paidUsd,
    currency: "USD",
    method: "paypal",
    status: "completed",
    paypal_transaction_id: paypalTxnId,
    // QA-7: distinguish deposit payments from full-price payments in reports.
    is_deposit: isDeposit,
  });

  // Mark session completed
  await supabase
    .from("payment_sessions")
    .update({ status: "completed", paypal_capture_id: paypalTxnId })
    .eq("id", session.id);

  // Correo de confirmación (best-effort, nunca bloquea la reserva). Se arma
  // desde la cita recién guardada, en el servidor.
  await sendBookingEmail(supabase, appointment.id, {
    kind: isDeposit ? "deposit" : "paid",
    usd: Number.isFinite(paidUsd) && paidUsd > 0 ? paidUsd : Number(session.amount_usd),
    local: amountLocal,
    currency: session.currency ?? "DOP",
  });

  return {
    success: true,
    appointmentId: appointment.id,
    paidAmount: Number(session.amount_usd),
    isDeposit,
  };
}
