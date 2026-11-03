const FALLBACK_TIMEZONE = "America/Santo_Domingo";

/**
 * Fecha ("YYYY-MM-DD") y hora ("HH:MM") actuales en la zona horaria del
 * negocio. El servidor corre en UTC; sin esto, a partir de las 8 p. m. en RD
 * "hoy" ya sería mañana.
 */
export function nowInTimezone(
  timezone: string | null | undefined,
  now: Date = new Date()
): { date: string; time: string } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || FALLBACK_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
  } catch {
    return nowInTimezone(FALLBACK_TIMEZONE, now);
  }
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "00";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
  };
}
