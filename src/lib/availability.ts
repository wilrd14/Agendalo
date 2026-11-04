/**
 * Reglas de disponibilidad de la reserva pública. Son funciones puras: las usa
 * el flujo del cliente (para ofrecer horas) y la ruta POST
 * /api/appointments/create (para validar), así que ambos lados aplican
 * exactamente la misma regla.
 */

export interface AvailabilityWindow {
  day_of_week: number;
  /** "HH:MM" o "HH:MM:SS" (así llegan los TIME de Postgres). */
  start_time: string;
  end_time: string;
  employee_id?: string | null;
}

/** Intervalo ocupado de una cita, en horas "HH:MM[:SS]". */
export interface BusyInterval {
  start: string;
  end: string;
}

/** "HH:MM" o "HH:MM:SS" → minutos desde la medianoche. NaN si es inválida. */
export function toMinutes(time: string): number {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(time.trim());
  if (!match) return Number.NaN;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 24 || m > 59) return Number.NaN;
  return h * 60 + m;
}

/** Minutos desde la medianoche → "HH:MM". */
export function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Día de la semana (0 = domingo) de una fecha "YYYY-MM-DD", sin depender de la zona horaria. */
export function dayOfWeekFromDateString(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * Horario aplicable a un día:
 * - Con empleado elegido: sus filas propias de ese día si tiene alguna; si no,
 *   el horario del negocio (filas con `employee_id` null).
 * - Sin empleado: solo el horario del negocio. Las filas de empleados no se
 *   mezclan con las del negocio.
 */
export function applicableWindows(
  availability: AvailabilityWindow[],
  dayOfWeek: number,
  employeeId?: string | null
): AvailabilityWindow[] {
  const ofDay = availability.filter((a) => a.day_of_week === dayOfWeek);
  const businessRows = ofDay.filter((a) => a.employee_id == null);
  if (!employeeId) return businessRows;
  const own = ofDay.filter((a) => a.employee_id === employeeId);
  return own.length > 0 ? own : businessRows;
}

/** True si el horario aplicable tiene al menos una franja ese día. */
export function hasAvailabilityOnDay(
  availability: AvailabilityWindow[],
  dayOfWeek: number,
  employeeId?: string | null
): boolean {
  return applicableWindows(availability, dayOfWeek, employeeId).length > 0;
}

/**
 * Cada cuántos minutos se ofrece una hora de inicio: 30 min, o 15 si el
 * servicio dura menos de 30 (un Tinte de 90 min ofrece 9:00, 9:30, 10:00…).
 */
export function slotStepMinutes(durationMinutes: number): number {
  return durationMinutes < 30 ? 15 : 30;
}

/**
 * Horas de inicio posibles dentro de las franjas, cada `slotStepMinutes`
 * desde la apertura de cada franja. Solo se ofrecen las horas en las que la
 * cita completa cabe antes del cierre. Resultado ordenado y sin duplicados.
 */
export function generateSlots(
  windows: AvailabilityWindow[],
  durationMinutes: number,
  stepMinutes: number = slotStepMinutes(durationMinutes)
): string[] {
  if (!(durationMinutes > 0) || !(stepMinutes > 0)) return [];
  const slots = new Set<number>();
  for (const w of windows) {
    const start = toMinutes(w.start_time);
    const end = toMinutes(w.end_time);
    if (Number.isNaN(start) || Number.isNaN(end)) continue;
    for (let t = start; t + durationMinutes <= end; t += stepMinutes) {
      slots.add(t);
    }
  }
  return [...slots].sort((a, b) => a - b).map(minutesToTime);
}

/** Solape de intervalos semiabiertos [aStart, aEnd) y [bStart, bEnd), en minutos. */
export function intervalsOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/** True si [start, start + duración) choca con alguna cita ocupada. */
export function overlapsBusy(
  start: string,
  durationMinutes: number,
  busy: BusyInterval[]
): boolean {
  const s = toMinutes(start);
  const e = s + durationMinutes;
  return busy.some((b) => {
    const bs = toMinutes(b.start);
    const be = toMinutes(b.end);
    if (Number.isNaN(bs) || Number.isNaN(be)) return false;
    return intervalsOverlap(s, e, bs, be);
  });
}

/**
 * True si la cita (fecha + hora de inicio) ya pasó respecto a `now`, que es
 * la fecha y hora actuales en la zona del negocio (ver `nowInTimezone`). Una
 * hora que empieza justo ahora también cuenta como pasada.
 */
export function isPastSlot(
  date: string,
  start: string,
  now: { date: string; time: string }
): boolean {
  if (date < now.date) return true;
  if (date > now.date) return false;
  return toMinutes(start) <= toMinutes(now.time);
}

/** True si [start, end) cabe entero dentro de alguna de las franjas. */
export function isWithinWindows(
  windows: AvailabilityWindow[],
  start: string,
  end: string
): boolean {
  const s = toMinutes(start);
  const e = toMinutes(end);
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return false;
  return windows.some((w) => {
    const ws = toMinutes(w.start_time);
    const we = toMinutes(w.end_time);
    return s >= ws && e <= we;
  });
}

/**
 * Horas libres para un día: las del horario aplicable, sin las que chocan con
 * citas ocupadas y sin las que ya pasaron (si `now` es del mismo día).
 */
export function getAvailableSlots(params: {
  availability: AvailabilityWindow[];
  date: string;
  employeeId?: string | null;
  durationMinutes: number;
  busy?: BusyInterval[];
  now?: { date: string; time: string } | null;
}): string[] {
  const { availability, date, employeeId, durationMinutes, busy = [], now } = params;
  const windows = applicableWindows(
    availability,
    dayOfWeekFromDateString(date),
    employeeId
  );
  return generateSlots(windows, durationMinutes).filter(
    (slot) =>
      !overlapsBusy(slot, durationMinutes, busy) &&
      !(now && isPastSlot(date, slot, now))
  );
}
