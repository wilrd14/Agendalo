interface IcsEvent {
  uid: string;
  summary: string;
  description: string;
  location?: string;
  dtstart: string; // YYYYMMDDTHHMMSS
  dtend: string;
  organizer?: string;
  url?: string;
}

/**
 * DTSTAMP must be expressed in UTC (RFC 5545 §3.8.7.2), so we use the UTC
 * getters and append the "Z" suffix. DTSTART/DTEND stay as floating local
 * times supplied by the caller.
 */
function formatIcsUtcDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    date.getUTCFullYear().toString() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    "T" +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    "Z"
  );
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    // Normalize CRLF / CR / LF to an escaped newline; a raw CR would otherwise
    // leak into the output and break the content line.
    .replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * Content lines must not exceed 75 octets (RFC 5545 §3.1). We measure UTF-8
 * bytes, not UTF-16 code units, and never split a character (accents, emoji)
 * across two lines. Continuation lines start with a single space, which
 * counts toward their 75-octet limit.
 */
function foldLine(line: string): string {
  const maxOctets = 75;
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= maxOctets) return line;

  const parts: string[] = [];
  let current = "";
  let currentOctets = 0;
  for (const char of line) {
    const charOctets = encoder.encode(char).length;
    const limit = parts.length === 0 ? maxOctets : maxOctets - 1;
    if (currentOctets + charOctets > limit) {
      parts.push(current);
      current = "";
      currentOctets = 0;
    }
    current += char;
    currentOctets += charOctets;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

export function generateIcsFile(event: IcsEvent): string {
  const now = formatIcsUtcDate(new Date());

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Agendalo//App de Reservas//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.uid}`,
    `DTSTAMP:${now}`,
    `DTSTART:${event.dtstart}`,
    `DTEND:${event.dtend}`,
    `SUMMARY:${escapeIcsText(event.summary)}`,
    `DESCRIPTION:${escapeIcsText(event.description)}`,
  ];

  if (event.location) {
    lines.push(`LOCATION:${escapeIcsText(event.location)}`);
  }

  if (event.url) {
    lines.push(`URL:${event.url}`);
  }

  // Reminder 24h before
  lines.push(
    "BEGIN:VALARM",
    "TRIGGER:-P1D",
    "ACTION:DISPLAY",
    "DESCRIPTION:Recordatorio de cita",
    "END:VALARM"
  );

  // Reminder 1h before
  lines.push(
    "BEGIN:VALARM",
    "TRIGGER:-PT1H",
    "ACTION:DISPLAY",
    "DESCRIPTION:Tu cita es en 1 hora",
    "END:VALARM"
  );

  lines.push("END:VEVENT", "END:VCALENDAR");

  return lines.map(foldLine).join("\r\n");
}

export function downloadIcsFile(content: string, filename: string) {
  const blob = new Blob([content], {
    type: "text/calendar;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}