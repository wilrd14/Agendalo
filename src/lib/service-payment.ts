import { createServiceClient } from "@/lib/supabase/server";
import { capturePaypalOrder, getPaypalOrderCapture } from "@/lib/paypal";
import { getPayPalEligibility } from "@/lib/plans";
import { isPastSlot } from "@/lib/availability";
import { nowInTimezone } from "@/lib/business-time";
import { resolveSlotEmployee, resolveClientIdByEmail, saveClientPhoneIfEmpty } from "@/lib/booking";
import { sendBookingEmail } from "@/lib/appointment-emails";

export interface CaptureResult {
  success: boolean;
  pending?: boolean;
  paidWithoutBooking?: boolean;
  alreadyCompleted?: boolean;
  error?: string;
  appointmentId?: string;
  paidAmount?: number;
  isDeposit?: boolean;
}

const pendingResult: CaptureResult = { success: false, pending: true };
const paidConflict: CaptureResult = {
  success: false,
  paidWithoutBooking: true,
  error: "PayPal confirmó el cobro, pero no pudimos confirmar tu cita. Contacta al negocio y no vuelvas a pagar.",
};

function failure(message: string): CaptureResult {
  return { success: false, error: message };
}
function genericError(stage: string, err: unknown): CaptureResult {
  const ref = Date.now().toString(36);
  console.error(`finalizePaypalPayment: ${stage} [${ref}]`, err);
  return failure(`No se pudo procesar el pago, intenta de nuevo. (ref: ${ref})`);
}

/** Webhook calls supply the verified capture ID and never initiate a charge. */
export async function finalizePaypalPayment(
  sessionId: string,
  orderId: string,
  eventCaptureId?: string
): Promise<CaptureResult> {
  const supabase = createServiceClient();
  const { data: session, error: sessionError } = await supabase
    .from("payment_sessions").select("*").eq("id", sessionId).maybeSingle();

  if (sessionError) return genericError("session lookup", sessionError);
  if (!session) return failure("Sesión de pago no encontrada");
  if (!orderId || session.paypal_order_id !== orderId) {
    return failure("Orden de pago no coincide con la sesión");
  }
  if (eventCaptureId && session.paypal_capture_id && session.paypal_capture_id !== eventCaptureId) {
    return failure("La captura de PayPal no coincide con la sesión.");
  }
  if (session.status === "completed") {
    return { success: true, alreadyCompleted: true, isDeposit: session.session_type === "deposit" };
  }
  if (session.status === "failed" && session.paypal_capture_id) return paidConflict;
  if (session.status === "cancelled" && !eventCaptureId) {
    return failure("Este pago se canceló. Vuelve a reservar.");
  }

  // Look up the order before charging, including for sessions created before
  // the review UI existed or after an interrupted capture response.
  type PaypalCapture = Awaited<ReturnType<typeof capturePaypalOrder>>;
  let capture: PaypalCapture | null;
  try {
    capture = await getPaypalOrderCapture(orderId);
  } catch (err) {
    if (session.paypal_capture_id && !eventCaptureId) return pendingResult;
    return genericError("order lookup", err);
  }
  if (eventCaptureId && (capture?.captureId !== eventCaptureId || capture?.status !== "COMPLETED")) {
    return failure("PayPal todavía no confirma la captura indicada.");
  }
  if (!capture && session.paypal_capture_id) return pendingResult;

  const captureMatches = (entry: PaypalCapture) =>
    Boolean(entry.captureId) &&
    (!session.paypal_capture_id || entry.captureId === session.paypal_capture_id) &&
    entry.amount?.currency_code === "USD" &&
    Number(entry.amount.value) === Number(session.amount_usd);

  if (capture && !captureMatches(capture)) return failure("La captura de PayPal no coincide con la sesión.");
  if (capture?.status === "PENDING") {
    if (!session.paypal_capture_id) {
      const { error } = await supabase.from("payment_sessions")
        .update({ paypal_capture_id: capture.captureId }).eq("id", session.id).eq("status", "pending");
      if (error) return genericError("save review", error);
    }
    return pendingResult;
  }
  if (capture && capture.status !== "COMPLETED") return failure("El pago no se completó.");

  if (!capture) {
    const eligibility = await getPayPalEligibility(supabase, session.business_id);
    if (!eligibility.allowed) return failure("El pago online por PayPal requiere un plan Pro vigente.");
    if (session.expires_at && new Date(session.expires_at) < new Date()) {
      return failure("La sesión de pago expiró");
    }
  }

  const { data: business } = await supabase.from("businesses")
    .select("name, timezone").eq("id", session.business_id).maybeSingle();
  const past = isPastSlot(session.appointment_date, session.start_time, nowInTimezone(business?.timezone));
  const slot = !past && session.status === "pending" ? await resolveSlotEmployee(supabase, {
    businessId: session.business_id,
    employeeId: session.employee_id ?? null,
    date: session.appointment_date,
    startTime: session.start_time,
    endTime: session.end_time,
  }) : null;

  if (!capture) {
    if (past) return failure("La fecha de la cita ya pasó");
    if (!slot?.ok) {
      return failure(slot?.reason === "employee"
        ? "Esa persona ya no está disponible para reservar. Elige otra."
        : "Ese horario ya no está disponible, elige otro.");
    }
    try {
      capture = await capturePaypalOrder(orderId);
    } catch (err) {
      // A simultaneous return may have finished the capture already.
      try { capture = await getPaypalOrderCapture(orderId); } catch { /* original error below */ }
      if (!capture) return genericError("capture failed", err);
    }
    if (!captureMatches(capture)) return failure("La captura de PayPal no coincide con la sesión.");
    if (capture.status === "PENDING") {
      const { error } = await supabase.from("payment_sessions")
        .update({ paypal_capture_id: capture.captureId }).eq("id", session.id).eq("status", "pending");
      if (error) return genericError("save review", error);
      return pendingResult;
    }
    if (capture.status !== "COMPLETED") return failure("El pago no se completó.");
  }

  const clientId = slot?.ok ? await resolveClientIdByEmail(supabase, session.client_email, session.client_name) : null;
  if (clientId) await saveClientPhoneIfEmpty(supabase, clientId, session.client_phone);
  // All booking writes are atomic; only the request that booked sends mail.
  const { data: booking, error: commitError } = await supabase.rpc("complete_paypal_booking", {
    p_session_id: session.id,
    p_order_id: orderId,
    p_capture_id: capture.captureId,
    p_amount_usd: Number(capture.amount.value),
    p_employee_id: slot?.ok ? slot.employeeId : null,
    p_client_id: clientId,
    p_bookable: Boolean(slot?.ok),
  }).single<{ outcome: "booked" | "already_completed" | "conflict"; appointment_id: string | null }>();

  if (commitError || !booking) return genericError("commit booking", commitError);
  if (booking.outcome === "conflict") {
    console.error("PayPal payment needs manual reconciliation", { sessionId, captureId: capture.captureId });
    return paidConflict;
  }

  const isDeposit = session.session_type === "deposit";
  if (booking.outcome === "booked" && booking.appointment_id) {
    await sendBookingEmail(supabase, booking.appointment_id, {
      kind: isDeposit ? "deposit" : "paid",
      usd: Number(capture.amount.value),
      local: Number(session.amount_dop),
      currency: session.currency ?? "DOP",
    });
  }
  return {
    success: true,
    alreadyCompleted: booking.outcome === "already_completed",
    appointmentId: booking.appointment_id ?? undefined,
    paidAmount: Number(session.amount_usd),
    isDeposit,
  };
}
