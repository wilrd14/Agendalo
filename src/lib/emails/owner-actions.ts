import { format } from "date-fns";
import { es } from "date-fns/locale";
import { sendEmail } from "@/lib/resend/send-email";
import { escapeHtml } from "@/lib/resend/email-templates";

/**
 * Correos que la clienta recibe cuando el dueño actúa sobre su cita desde el
 * panel (confirmar, cancelar o rechazar el comprobante de transferencia).
 * Plantillas propias, en el mundo «Afiche de fiesta»: papel, tinta, rosa solo
 * para el botón, esquinas rectas.
 */

export type OwnerAction = "confirmed" | "cancelled" | "receipt_rejected";

export interface OwnerActionEmailData {
  businessName: string;
  businessPhone?: string | null;
  clientName: string;
  serviceName: string;
  /** "YYYY-MM-DD" */
  date: string;
  /** "HH:MM" o "HH:MM:SS" */
  startTime: string;
  endTime?: string | null;
  /** Motivo de la cancelación escrito por el dueño (opcional). */
  reason?: string | null;
  /** Enlace para cancelar (correo de confirmación). */
  cancelUrl?: string | null;
  /** Enlace a la página de reservas (correo de cancelación). */
  bookingUrl?: string | null;
  /** Enlace para subir otro comprobante (correo de comprobante rechazado). */
  receiptUrl?: string | null;
}

const PAPER = "#f2f3f3";
const CARD = "#ffffff";
const INK = "#141414";
const MUTED = "#55554f";
const PINK = "#ff3d7f";
const MARKER = "#ffe14d";
const FONT = "Archivo, 'Arial Narrow', Helvetica, Arial, sans-serif";

const e = (v: string | null | undefined) => (v ? escapeHtml(v) : "");
const hhmm = (t: string | null | undefined) => (t ?? "").slice(0, 5);

function longDate(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  return format(d, "EEEE d 'de' MMMM yyyy", { locale: es });
}

function row(label: string, value: string): string {
  return `<tr>
    <td style="padding:8px 0;color:${MUTED};font-size:14px;width:96px;vertical-align:top;">${label}</td>
    <td style="padding:8px 0;color:${INK};font-size:16px;font-weight:700;">${value}</td>
  </tr>`;
}

function button(href: string, label: string): string {
  return `<a href="${e(href)}" style="display:inline-block;background:${PINK};color:${INK};font-weight:700;font-size:15px;text-decoration:none;padding:12px 20px;">${label}</a>`;
}

function layout(headline: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="es">
  <body style="margin:0;padding:0;background:${PAPER};font-family:${FONT};color:${INK};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAPER};padding:32px 16px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${CARD};">
          <tr><td style="padding:32px 28px 8px;">
            <h1 style="margin:0;font-size:40px;line-height:0.95;font-weight:900;text-transform:uppercase;letter-spacing:-0.01em;color:${INK};">${headline}</h1>
          </td></tr>
          <tr><td style="padding:16px 28px 32px;">${body}</td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

function details(d: OwnerActionEmailData, strike = false): string {
  const time = d.endTime ? `${hhmm(d.startTime)} – ${hhmm(d.endTime)}` : hhmm(d.startTime);
  const timeCell = strike
    ? `<span style="text-decoration:line-through;">${e(time)}</span>`
    : `<span style="background:${MARKER};padding:0 4px;">${e(time)}</span>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:2px solid ${INK};border-bottom:2px solid ${INK};margin:8px 0 24px;">
    ${row("Servicio", e(d.serviceName))}
    ${row("Día", e(longDate(d.date)))}
    ${row("Hora", timeCell)}
    ${row("Lugar", e(d.businessName))}
  </table>`;
}

export function ownerActionEmail(
  action: OwnerAction,
  d: OwnerActionEmailData
): { subject: string; html: string } {
  const hello = `<p style="margin:0 0 12px;font-size:16px;">Hola <strong>${e(d.clientName)}</strong>,</p>`;
  const contact = d.businessPhone
    ? `<p style="margin:24px 0 0;color:${MUTED};font-size:14px;">¿Dudas? Llama o escribe a ${e(d.businessName)} al ${e(d.businessPhone)}.</p>`
    : "";

  if (action === "confirmed") {
    const cancel = d.cancelUrl
      ? `<p style="margin:0;color:${MUTED};font-size:14px;">¿No puedes ir? <a href="${e(d.cancelUrl)}" style="color:${INK};font-weight:700;">Cancela tu cita</a> para liberar el espacio.</p>`
      : "";
    return {
      subject: `Tu cita en ${d.businessName} está confirmada`,
      html: layout(
        "Tu cita está confirmada",
        `${hello}
        <p style="margin:0 0 8px;font-size:16px;">${e(d.businessName)} confirmó tu cita. Te esperamos.</p>
        ${details(d)}
        ${cancel}
        ${contact}`
      ),
    };
  }

  if (action === "receipt_rejected") {
    const why = d.reason?.trim()
      ? `<p style="margin:0 0 24px;font-size:15px;"><strong>Motivo:</strong> ${e(d.reason.trim())}</p>`
      : "";
    const upload = d.receiptUrl
      ? `<p style="margin:0;">${button(d.receiptUrl, "Subir otro comprobante")}</p>`
      : "";
    return {
      subject: `${d.businessName} no pudo validar tu comprobante`,
      html: layout(
        "Revisa tu comprobante",
        `${hello}
        <p style="margin:0 0 8px;font-size:16px;">${e(d.businessName)} no pudo validar el comprobante de transferencia de tu cita. Tu cita sigue pendiente.</p>
        ${details(d)}
        ${why}
        ${upload}
        ${contact}`
      ),
    };
  }

  const reason = d.reason?.trim()
    ? `<p style="margin:0 0 24px;font-size:15px;"><strong>Motivo:</strong> ${e(d.reason.trim())}</p>`
    : "";
  const rebook = d.bookingUrl
    ? `<p style="margin:0;">${button(d.bookingUrl, "Reservar otra hora")}</p>`
    : "";
  return {
    subject: `Tu cita en ${d.businessName} fue cancelada`,
    html: layout(
      "Tu cita fue cancelada",
      `${hello}
      <p style="margin:0 0 8px;font-size:16px;">${e(d.businessName)} canceló tu cita.</p>
      ${details(d, true)}
      ${reason}
      ${rebook}
      ${contact}`
    ),
  };
}

/** Envía el correo; nunca lanza (el cambio de estado ya se guardó). */
export async function sendOwnerActionEmail(
  to: string,
  action: OwnerAction,
  data: OwnerActionEmailData
): Promise<boolean> {
  try {
    const { subject, html } = ownerActionEmail(action, data);
    const result = await sendEmail({ to, subject, html });
    return result.ok;
  } catch (err) {
    console.error("sendOwnerActionEmail:", err);
    return false;
  }
}
