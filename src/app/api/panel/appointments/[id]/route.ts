import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { nowInTimezone } from "@/lib/business-time";
import {
  balanceDue,
  canComplete,
  canReactivate,
  type AppointmentStatus,
  type DepositStatus,
} from "@/lib/appointment-rules";
import { sendOwnerActionEmail } from "@/lib/emails/owner-actions";
import { appointmentRecipient } from "@/lib/booking-contact";
import type { TransferReceiptStatus } from "@/lib/transfer-receipt";

export const dynamic = "force-dynamic";

/**
 * Acciones del dueño sobre una cita de su negocio. La sesión del dueño
 * verifica que la cita es suya (RLS); solo después se escribe con service
 * role, porque payments no tiene política UPDATE para el dueño y algunas
 * acciones tocan dos tablas.
 */
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm") }),
  z.object({
    action: z.literal("cancel"),
    reason: z.string().trim().max(500).optional(),
  }),
  z.object({ action: z.literal("complete") }),
  z.object({ action: z.literal("reactivate") }),
  z.object({ action: z.literal("refund-deposit") }),
  z.object({
    action: z.literal("register-payment"),
    amount: z.number().positive(),
    method: z.enum(["transfer", "cash"]),
  }),
  // Comprobante de transferencia: aceptar confirma la cita (y, si el dueño
  // pone el monto, registra el pago); rechazar deja la cita pendiente para
  // que el cliente suba otro.
  z.object({
    action: z.literal("accept-receipt"),
    amount: z.number().positive().optional(),
  }),
  z.object({
    action: z.literal("reject-receipt"),
    reason: z.string().trim().max(500).optional(),
  }),
]);

export type PanelAppointmentAction = z.infer<typeof bodySchema>;

interface AppointmentRecord {
  id: string;
  business_id: string;
  date: string;
  start_time: string;
  end_time: string;
  status: AppointmentStatus;
  deposit_amount: number | null;
  deposit_status: DepositStatus | null;
  cancel_token: string | null;
  transfer_receipt_status: TransferReceiptStatus | null;
  services: { name: string; price: number; currency: string } | null;
  client_contact_name: string | null;
  client_contact_email: string | null;
  payments: {
    amount: number;
    currency: string;
    status: string;
    is_deposit: boolean;
  }[];
}

const fail = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return fail("No autorizado", 401);

    const { data: business } = await supabase
      .from("businesses")
      .select("id, name, phone, slug, timezone")
      .eq("owner_id", user.id)
      .maybeSingle();
    if (!business) return fail("Negocio no encontrado", 403);

    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return fail("Datos inválidos", 400);
    const body = parsed.data;

    // Verificación con la sesión del dueño: la cita debe ser de su negocio.
    const { data: owned } = await supabase
      .from("appointments")
      .select("id")
      .eq("id", id)
      .eq("business_id", business.id)
      .maybeSingle();
    if (!owned) return fail("Cita no encontrada", 404);

    const admin = createServiceClient();
    const { data: raw, error: loadError } = await admin
      .from("appointments")
      .select(
        "id, business_id, date, start_time, end_time, status, deposit_amount, deposit_status, cancel_token, transfer_receipt_status, services(name, price, currency), client_contact_name, client_contact_email, payments(amount, currency, status, is_deposit)"
      )
      .eq("id", id)
      .eq("business_id", business.id)
      .maybeSingle();
    if (loadError || !raw) return fail("Cita no encontrada", 404);
    const appt = raw as unknown as AppointmentRecord;

    const now = nowInTimezone(business.timezone);
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
    const recipient = appointmentRecipient(appt.client_contact_email);
    const emailData = {
      businessName: business.name,
      businessPhone: business.phone,
      clientName: appt.client_contact_name?.trim() || "Cliente",
      serviceName: appt.services?.name ?? "Servicio",
      date: appt.date,
      startTime: appt.start_time,
      endTime: appt.end_time,
    };

    const updateAppointment = async (patch: Record<string, unknown>) => {
      const { error } = await admin
        .from("appointments")
        .update(patch)
        .eq("id", appt.id)
        .eq("business_id", business.id);
      if (error) throw error;
    };

    switch (body.action) {
      case "confirm": {
        if (appt.status !== "pending") return fail("Solo se confirman citas pendientes", 409);
        // Confirmar con un comprobante por revisar equivale a aceptarlo.
        await updateAppointment(
          appt.transfer_receipt_status === "submitted"
            ? { status: "confirmed", transfer_receipt_status: "accepted", transfer_receipt_note: null }
            : { status: "confirmed" }
        );
        const emailSent = recipient
          ? await sendOwnerActionEmail(recipient, "confirmed", {
              ...emailData,
              cancelUrl: appt.cancel_token ? `${siteUrl}/cancelar/${appt.cancel_token}` : null,
            })
          : false;
        return NextResponse.json({ ok: true, status: "confirmed", emailSent });
      }

      case "cancel": {
        if (appt.status !== "pending" && appt.status !== "confirmed") {
          return fail("Esta cita ya no se puede cancelar", 409);
        }
        const reason = body.reason || null;
        await updateAppointment({ status: "cancelled", cancellation_reason: reason });
        const emailSent = recipient
          ? await sendOwnerActionEmail(recipient, "cancelled", {
              ...emailData,
              reason,
              bookingUrl: business.slug ? `${siteUrl}/${business.slug}` : null,
            })
          : false;
        return NextResponse.json({ ok: true, status: "cancelled", emailSent });
      }

      case "complete": {
        if (!canComplete(appt, now)) {
          return fail("Solo se completa una cita confirmada cuya hora ya llegó", 409);
        }
        await updateAppointment({ status: "completed" });
        return NextResponse.json({ ok: true, status: "completed" });
      }

      case "reactivate": {
        if (!canReactivate(appt, now)) return fail("Esta cita no se puede reactivar", 409);
        await updateAppointment({ status: "pending", cancellation_reason: null });
        return NextResponse.json({ ok: true, status: "pending" });
      }

      case "refund-deposit": {
        if (appt.status !== "cancelled" || appt.deposit_status !== "paid") {
          return fail("Solo se reembolsa el depósito pagado de una cita cancelada", 409);
        }
        // Primero el pago (deja de sumar en ingresos), luego la cita.
        const { error: payError } = await admin
          .from("payments")
          .update({ status: "refunded" })
          .eq("appointment_id", appt.id)
          .eq("business_id", business.id)
          .eq("is_deposit", true)
          .eq("status", "completed");
        if (payError) throw payError;
        await updateAppointment({ deposit_status: "refunded" });
        return NextResponse.json({ ok: true, deposit_status: "refunded" });
      }

      case "accept-receipt": {
        if (appt.transfer_receipt_status !== "submitted") {
          return fail("No hay un comprobante por revisar en esta cita", 409);
        }
        if (appt.status !== "pending") return fail("Solo se aceptan comprobantes de citas pendientes", 409);
        let amount: number | null = null;
        if (body.amount !== undefined) {
          const due = balanceDue(appt);
          amount = Math.round(body.amount * 100) / 100;
          if (amount > due) return fail("El monto supera el saldo pendiente", 400);
        }
        await updateAppointment({ status: "confirmed", transfer_receipt_status: "accepted", transfer_receipt_note: null });
        let payment: unknown = null;
        if (amount !== null && amount > 0) {
          const { data, error } = await admin
            .from("payments")
            .insert({
              business_id: business.id,
              appointment_id: appt.id,
              amount,
              currency: appt.services?.currency ?? "DOP",
              method: "transfer",
              status: "completed",
              is_deposit: false,
            })
            .select("id, amount, currency, status, is_deposit, method")
            .single();
          if (error) throw error;
          payment = data;
        }
        const emailSent = recipient
          ? await sendOwnerActionEmail(recipient, "confirmed", {
              ...emailData,
              cancelUrl: appt.cancel_token ? `${siteUrl}/cancelar/${appt.cancel_token}` : null,
            })
          : false;
        return NextResponse.json({
          ok: true,
          status: "confirmed",
          transfer_receipt_status: "accepted",
          payment,
          emailSent,
        });
      }

      case "reject-receipt": {
        if (appt.transfer_receipt_status !== "submitted") {
          return fail("No hay un comprobante por revisar en esta cita", 409);
        }
        if (appt.status !== "pending") return fail("Solo se rechazan comprobantes de citas pendientes", 409);
        const reason = body.reason || null;
        await updateAppointment({ transfer_receipt_status: "rejected", transfer_receipt_note: reason });
        const emailSent = recipient
          ? await sendOwnerActionEmail(recipient, "receipt_rejected", {
              ...emailData,
              reason,
              receiptUrl: appt.cancel_token ? `${siteUrl}/cancelar/${appt.cancel_token}` : null,
            })
          : false;
        return NextResponse.json({ ok: true, transfer_receipt_status: "rejected", emailSent });
      }

      case "register-payment": {
        if (appt.status !== "completed" && appt.status !== "confirmed") {
          return fail("Solo se registran pagos de citas confirmadas o completadas", 409);
        }
        const due = balanceDue(appt);
        if (due <= 0) return fail("Esta cita ya está pagada", 409);
        const amount = Math.round(body.amount * 100) / 100;
        if (amount > due) return fail("El monto supera el saldo pendiente", 400);
        const currency = appt.services?.currency ?? "DOP";
        const { data: payment, error } = await admin
          .from("payments")
          .insert({
            business_id: business.id,
            appointment_id: appt.id,
            amount,
            currency,
            method: body.method,
            status: "completed",
            is_deposit: false,
          })
          .select("id, amount, currency, status, is_deposit, method")
          .single();
        if (error) throw error;
        return NextResponse.json({ ok: true, payment });
      }
    }
  } catch (err) {
    const ref = Date.now().toString(36);
    console.error(`panel/appointments [${ref}]`, err);
    return fail(`No se pudo guardar el cambio, intenta de nuevo. (ref: ${ref})`, 500);
  }
}
