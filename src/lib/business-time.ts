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

/** "HH:MM:SS" o "HH:MM" → "HH:MM" (los TIME de Postgres llegan con segundos). */
export function formatTime(time: string | null | undefined): string {
  if (!time) return "";
  const match = /^(\d{1,2}):(\d{2})/.exec(time.trim());
  if (!match) return time;
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

/**
 * Minutos que faltan desde `now` (fecha y hora en la zona del negocio, ver
 * `nowInTimezone`) hasta `date` + `time`. Negativo si ya pasó. Los dos lados
 * están en la misma zona, así que se comparan como horas «de pared».
 */
export function minutesUntil(
  date: string,
  time: string,
  now: { date: string; time: string }
): number {
  const toWall = (d: string, t: string) => {
    const [y, m, day] = d.split("-").map(Number);
    const [h, min] = formatTime(t).split(":").map(Number);
    return Date.UTC(y, m - 1, day, h, min) / 60000;
  };
  return Math.round(toWall(date, time) - toWall(now.date, now.time));
}
