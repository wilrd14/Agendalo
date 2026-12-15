/**
 * Escapes HTML-significant characters so user-controlled strings (client
 * name, notes-derived fields, price notes, etc.) can never break out of the
 * surrounding markup or inject arbitrary HTML/script into the sent email
 * (see C-4).
 */
export function escapeHtml(value: string): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function esc(value: string | undefined | null): string {
  return value ? escapeHtml(value) : "";
}

// Paleta «Afiche de fiesta» (DESIGN.md): papel, tinta, rosa solo para la
// acción, amarillo una vez (la hora). Esquinas rectas y sin sombras.
const PAPER = "#f2f3f3";
const CARD = "#ffffff";
const INK = "#141414";
const PINK = "#ff3d7f";
const MARKER = "#ffe14d";
const TONE_1 = "#ecece7";
const MUTED = "#55554f";
const FONT = "Archivo, 'Helvetica Neue', Helvetica, Arial, sans-serif";
const DISPLAY = `font-family:${FONT};font-weight:900;text-transform:uppercase;letter-spacing:-0.01em;line-height:0.95;`;

export interface EmailRow {
  label: string;
  value: string;
}

export interface PosterEmail {
  /** Titular del afiche («RECIBIMOS TU RESERVA», «CITA CANCELADA»). */
  heading: string;
  clientName: string;
  /** Párrafo bajo el saludo. Texto plano. */
  intro: string;
  serviceName: string;
  /** Fecha larga ya formateada («lunes 9 de noviembre»). */
  date: string;
  /** "HH:MM". Va resaltada: es el dato de la vista. */
  startTime: string;
  endTime?: string;
  businessName: string;
  /** Estado de la cita / del pago («Pendiente de pago», «Pagada»). */
  status?: string;
  /** Filas de pago (monto, depósito, resto). */
  paymentRows?: EmailRow[];
  /** Datos bancarios para transferir. */
  transfer?: {
    title: string;
    rows: EmailRow[];
    notes?: string | null;
    /** Enlace donde el cliente sube el comprobante de la transferencia. */
    receiptUrl?: string;
  };
  /** Nota corta bajo los pagos. */
  note?: string;
  cancelUrl?: string;
  businessPhone?: string | null;
}

function rowsHtml(rows: EmailRow[]): string {
  return rows
    .map(
      (r) => `
        <tr>
          <td style="padding:6px 0;color:${MUTED};font-size:14px;">${esc(r.label)}</td>
          <td style="padding:6px 0;color:${INK};font-size:15px;font-weight:700;text-align:right;">${esc(r.value)}</td>
        </tr>`
    )
    .join("");
}

/** Correo con la cita como afiche: servicio, día, hora y negocio en grande. */
export function posterEmail(data: PosterEmail): string {
  const time = data.endTime
    ? `<span style="background:${MARKER};padding:0 6px;">${esc(data.startTime)}</span><span style="font-family:${FONT};font-size:16px;font-weight:700;text-transform:none;letter-spacing:0;"> &nbsp;hasta las ${esc(data.endTime)}</span>`
    : `<span style="background:${MARKER};padding:0 6px;">${esc(data.startTime)}</span>`;

  const payment =
    data.paymentRows && data.paymentRows.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px;">${rowsHtml(data.paymentRows)}</table>`
      : "";

  const transfer = data.transfer
    ? `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px;background:${TONE_1};">
        <tr><td style="padding:16px 20px;">
          <p style="margin:0 0 8px;color:${INK};font-size:16px;font-weight:700;">${esc(data.transfer.title)}</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rowsHtml(data.transfer.rows)}</table>
          ${data.transfer.notes ? `<p style="margin:10px 0 0;color:${INK};font-size:14px;line-height:1.5;">${esc(data.transfer.notes)}</p>` : ""}
          ${data.transfer.receiptUrl ? `<p style="margin:14px 0 0;color:${INK};font-size:14px;line-height:1.5;">Cuando transfieras, sube el comprobante para que el negocio confirme tu cita.</p>
          <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:10px;"><tr><td style="background:${INK};">
            <a href="${esc(data.transfer.receiptUrl)}" style="display:inline-block;padding:12px 20px;font-family:${FONT};font-size:15px;font-weight:600;color:${CARD};text-decoration:none;">Subir comprobante</a>
          </td></tr></table>` : ""}
        </td></tr>
      </table>`
    : "";

  const note = data.note
    ? `<p style="margin:16px 0 0;color:${MUTED};font-size:14px;line-height:1.5;">${esc(data.note)}</p>`
    : "";

  const cancel = data.cancelUrl
    ? `
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:28px;">
        <tr><td style="background:${PINK};">
          <a href="${esc(data.cancelUrl)}" style="display:inline-block;padding:14px 24px;font-family:${FONT};font-size:15px;font-weight:600;color:${INK};text-decoration:none;">Cancelar mi cita</a>
        </td></tr>
      </table>
      <p style="margin:10px 0 0;color:${MUTED};font-size:13px;line-height:1.5;">Puedes cancelar desde este enlace hasta 24 horas antes.${data.businessPhone ? ` Después, escribe al negocio al ${esc(data.businessPhone)}.` : ""}</p>`
    : data.businessPhone
      ? `<p style="margin:24px 0 0;color:${INK};font-size:14px;">¿Dudas o cambios? Escribe al negocio al <strong>${esc(data.businessPhone)}</strong>.</p>`
      : "";

  return `<!DOCTYPE html>
<html lang="es">
  <body style="margin:0;padding:0;background:${PAPER};font-family:${FONT};color:${INK};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAPER};padding:32px 16px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${CARD};">
          <tr><td style="padding:28px 28px 8px;">
            <p style="margin:0 0 16px;${DISPLAY}font-size:16px;">Agendalo</p>
            <h1 style="margin:0;${DISPLAY}font-size:40px;color:${INK};">${esc(data.heading)}</h1>
            <p style="margin:20px 0 0;font-size:16px;line-height:1.5;">Hola <strong>${esc(data.clientName)}</strong>,</p>
            <p style="margin:8px 0 0;font-size:16px;line-height:1.5;">${esc(data.intro)}</p>
          </td></tr>
          <tr><td style="padding:20px 28px 0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:4px solid ${INK};">
              <tr><td style="padding-top:16px;">
                <p style="margin:0;font-size:13px;font-weight:600;">Servicio</p>
                <p style="margin:4px 0 0;${DISPLAY}font-size:32px;">${esc(data.serviceName)}</p>
                <p style="margin:16px 0 0;font-size:13px;font-weight:600;">Día</p>
                <p style="margin:4px 0 0;${DISPLAY}font-size:26px;">${esc(data.date)}</p>
                <p style="margin:16px 0 0;font-size:13px;font-weight:600;">Hora</p>
                <p style="margin:4px 0 0;${DISPLAY}font-size:44px;">${time}</p>
                <p style="margin:16px 0 0;font-size:13px;font-weight:600;">Negocio</p>
                <p style="margin:4px 0 0;${DISPLAY}font-size:26px;">${esc(data.businessName)}</p>
                ${data.status ? `<p style="margin:16px 0 0;font-size:13px;font-weight:600;">Estado</p><p style="margin:4px 0 0;font-size:16px;font-weight:700;">${esc(data.status)}</p>` : ""}
              </td></tr>
            </table>
          </td></tr>
          <tr><td style="padding:0 28px 28px;">
            ${payment}
            ${transfer}
            ${note}
            ${cancel}
          </td></tr>
        </table>
        <p style="margin:16px 0 0;color:${MUTED};font-size:12px;">Enviado por Agendalo</p>
      </td></tr>
    </table>
  </body>
</html>`;
}

/**
 * Datos de las rutas internas /api/emails/appointment-reminder y
 * appointment-cancelled (protegidas con secreto).
 */
interface AppointmentEmailData {
  businessName: string;
  clientName: string;
  serviceName: string;
  date: string;
  startTime: string;
  endTime: string;
  businessPhone?: string;
  cancelUrl?: string;
}

export function appointmentReminderEmail(data: AppointmentEmailData): string {
  return posterEmail({
    heading: "Recordatorio de tu cita",
    clientName: data.clientName,
    intro: `Te recordamos tu próxima cita con ${data.businessName}.`,
    serviceName: data.serviceName,
    date: data.date,
    startTime: data.startTime,
    endTime: data.endTime,
    businessName: data.businessName,
    cancelUrl: data.cancelUrl,
    businessPhone: data.businessPhone,
  });
}

export function appointmentCancelledEmail(
  data: Omit<AppointmentEmailData, "endTime" | "cancelUrl"> & {
    endTime?: string;
    reason?: string | null;
  }
): string {
  return posterEmail({
    heading: "Cita cancelada",
    clientName: data.clientName,
    intro: `Tu cita con ${data.businessName} quedó cancelada y el horario se liberó. Si quieres, puedes reservar otra cuando te venga bien.`,
    serviceName: data.serviceName,
    date: data.date,
    startTime: data.startTime,
    endTime: data.endTime,
    businessName: data.businessName,
    status: "Cancelada",
    note: data.reason ? `Motivo: ${data.reason}` : undefined,
    businessPhone: data.businessPhone,
  });
}
