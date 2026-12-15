import { appointmentRecipient } from "@/lib/booking-contact";
import type { SupabaseClient } from "@supabase/supabase-js";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { sendEmail } from "@/lib/resend/send-email";
import {
  appointmentCancelledEmail,
  posterEmail,
  type EmailRow,
} from "@/lib/resend/email-templates";
import { formatTime } from "@/lib/business-time";
import { formatMoney, formatUsd } from "@/components/booking/money";

/**
 * Correos al cliente sobre su cita. Solo servidor (service role): el
 * destinatario y el contenido salen siempre de la cita guardada en la base,
 * nunca de lo que mande el navegador.
 */

export type BookingPayment =
  /** Reserva sin pago online (transferencia o pago en el negocio). */
  | { kind: "pending" }
  /** Pago completo por PayPal. `local` en la moneda del negocio. */
  | { kind: "paid"; usd: number; local: number; currency: string }
  /** Depósito por PayPal; el resto se paga en el negocio. */
  | { kind: "deposit"; usd: number; local: number; currency: string };

export interface TransferDetails {
  bank_name: string | null;
  account_holder: string | null;
  account_number: string | null;
  transfer_notes: string | null;
}

export interface BookingEmailData {
  clientName: string;
  serviceName: string;
  servicePrice: number;
  currency: string;
  businessName: string;
  businessPhone: string | null;
  date: string;
  startTime: string;
  endTime: string;
  cancelUrl: string | null;
  transfer: TransferDetails | null;
}

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, "");
}

export function cancelUrlFor(token: string | null | undefined): string | null {
  return token ? `${siteUrl()}/cancelar/${token}` : null;
}

/** «lunes 9 de noviembre» a partir de "YYYY-MM-DD". */
export function longDate(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  return Number.isNaN(d.getTime()) ? date : format(d, "EEEE d 'de' MMMM", { locale: es });
}

function hasTransfer(t: TransferDetails | null): t is TransferDetails {
  return Boolean(t && (t.bank_name || t.account_holder || t.account_number));
}

/** Asunto y HTML del correo de reserva según cómo se pagó. Función pura. */
export function buildBookingEmail(
  data: BookingEmailData,
  payment: BookingPayment
): { subject: string; html: string } {
  const money = (n: number) => formatMoney(n, data.currency);
  const base = {
    clientName: data.clientName,
    serviceName: data.serviceName,
    date: longDate(data.date),
    startTime: formatTime(data.startTime),
    endTime: formatTime(data.endTime),
    businessName: data.businessName,
    cancelUrl: data.cancelUrl ?? undefined,
    businessPhone: data.businessPhone,
  };

  if (payment.kind === "paid") {
    return {
      subject: `Cita pagada en ${data.businessName}`,
      html: posterEmail({
        ...base,
        heading: "¡Pago recibido!",
        intro: `Tu cita en ${data.businessName} está confirmada y pagada. No tienes que pagar nada más en el negocio.`,
        status: "Confirmada y pagada",
        paymentRows: [
          { label: "Pagado por PayPal", value: formatUsd(payment.usd) },
          { label: "Equivalente", value: formatMoney(payment.local, payment.currency) },
        ],
      }),
    };
  }

  if (payment.kind === "deposit") {
    const rest = Math.max(0, Number((data.servicePrice - payment.local).toFixed(2)));
    return {
      subject: `Cita confirmada en ${data.businessName}`,
      html: posterEmail({
        ...base,
        heading: "¡Depósito pagado!",
        intro: `Tu cita en ${data.businessName} está confirmada con el depósito. El resto se paga en el negocio el día de la cita.`,
        status: "Confirmada con depósito",
        paymentRows: [
          {
            label: "Depósito pagado por PayPal",
            value: `${formatUsd(payment.usd)} (${formatMoney(payment.local, payment.currency)})`,
          },
          { label: "Resto a pagar en el negocio", value: money(rest) },
          { label: "Precio del servicio", value: money(data.servicePrice) },
        ],
      }),
    };
  }

  // Reserva pendiente: nunca dice «confirmada».
  const transfer = hasTransfer(data.transfer) ? data.transfer : null;
  if (transfer) {
    const rows: EmailRow[] = [];
    if (transfer.bank_name) rows.push({ label: "Banco", value: transfer.bank_name });
    if (transfer.account_holder) rows.push({ label: "Titular", value: transfer.account_holder });
    if (transfer.account_number) rows.push({ label: "Cuenta", value: transfer.account_number });
    return {
      subject: `Recibimos tu reserva en ${data.businessName}`,
      html: posterEmail({
        ...base,
        heading: "Recibimos tu reserva",
        intro: `Tu reserva en ${data.businessName} quedó registrada. Está pendiente hasta que el negocio reciba tu transferencia y la confirme.`,
        status: "Pendiente de pago",
        paymentRows: [{ label: "Monto a transferir", value: money(data.servicePrice) }],
        transfer: {
          title: "Datos para transferir",
          rows,
          notes: transfer.transfer_notes,
          // La página del enlace del correo también recibe el comprobante.
          receiptUrl: data.cancelUrl ?? undefined,
        },
      }),
    };
  }

  return {
    subject: `Recibimos tu reserva en ${data.businessName}`,
    html: posterEmail({
      ...base,
      heading: "Recibimos tu reserva",
      intro: `Tu reserva en ${data.businessName} quedó registrada. El negocio la confirmará pronto.`,
      status: "Pendiente de confirmación",
      paymentRows: [
        { label: "Precio", value: money(data.servicePrice) },
        { label: "Pago", value: "En el negocio" },
      ],
    }),
  };
}

type One<T> = T | T[] | null;
const one = <T>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

interface LoadedAppointment {
  data: BookingEmailData;
  to: string | null;
  businessId: string;
}

/** Lee la cita, su servicio, negocio y cliente para armar un correo. */
async function loadAppointment(
  supabase: SupabaseClient,
  appointmentId: string
): Promise<LoadedAppointment | null> {
  const { data: appt } = await supabase
    .from("appointments")
    .select(
      "id, business_id, client_contact_name, client_contact_email, date, start_time, end_time, cancel_token, services(name, price, currency), businesses(name, phone, currency)"
    )
    .eq("id", appointmentId)
    .maybeSingle();
  if (!appt) return null;

  const service = one(appt.services as One<{ name: string; price: number; currency: string | null }>);
  const business = one(appt.businesses as One<{ name: string; phone: string | null; currency: string | null }>);

  return {
    to: appointmentRecipient(appt.client_contact_email),
    businessId: appt.business_id as string,
    data: {
      clientName: appt.client_contact_name?.trim() || "cliente",
      serviceName: service?.name ?? "Servicio",
      servicePrice: Number(service?.price ?? 0),
      currency: service?.currency || business?.currency || "DOP",
      businessName: business?.name ?? "el negocio",
      businessPhone: business?.phone ?? null,
      date: appt.date as string,
      startTime: appt.start_time as string,
      endTime: appt.end_time as string,
      cancelUrl: cancelUrlFor(appt.cancel_token as string | null),
      transfer: null,
    },
  };
}

/**
 * Envía el correo de reserva al cliente de la cita. Best-effort: nunca lanza
 * y devuelve false si no se pudo enviar.
 */
export async function sendBookingEmail(
  supabase: SupabaseClient,
  appointmentId: string,
  payment: BookingPayment
): Promise<boolean> {
  try {
    const loaded = await loadAppointment(supabase, appointmentId);
    if (!loaded?.to) return false;

    if (payment.kind === "pending") {
      const { data: transfer } = await supabase
        .from("business_payment_methods")
        .select("bank_name, account_holder, account_number, transfer_notes")
        .eq("business_id", loaded.businessId)
        .eq("type", "transfer")
        .eq("is_enabled", true)
        .maybeSingle();
      loaded.data.transfer = (transfer as TransferDetails | null) ?? null;
    }

    const { subject, html } = buildBookingEmail(loaded.data, payment);
    const result = await sendEmail({ to: loaded.to, subject, html });
    return result.ok;
  } catch (err) {
    console.error("sendBookingEmail failed", err);
    return false;
  }
}

/** Correo de cancelación al cliente. Best-effort: nunca lanza. */
export async function sendCancellationEmail(
  supabase: SupabaseClient,
  appointmentId: string,
  reason?: string | null
): Promise<boolean> {
  try {
    const loaded = await loadAppointment(supabase, appointmentId);
    if (!loaded?.to) return false;
    const d = loaded.data;
    const html = appointmentCancelledEmail({
      businessName: d.businessName,
      clientName: d.clientName,
      serviceName: d.serviceName,
      date: longDate(d.date),
      startTime: formatTime(d.startTime),
      endTime: formatTime(d.endTime),
      businessPhone: d.businessPhone ?? undefined,
      reason,
    });
    const result = await sendEmail({
      to: loaded.to,
      subject: `Cita cancelada en ${d.businessName}`,
      html,
    });
    return result.ok;
  } catch (err) {
    console.error("sendCancellationEmail failed", err);
    return false;
  }
}
