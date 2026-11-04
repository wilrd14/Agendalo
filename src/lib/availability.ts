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
  /** Empleado de la cita (null/ausente = cita sin empleado). */
  employee_id?: string | null;
}

/**
 * Citas que ocupan a quien se reserva:
 * - Con empleado: solo las de ese empleado. Las citas sin empleado (antiguas
 *   o de antes de tener equipo) no bloquean a ningún empleado, igual que el
 *   constraint de la migración 0024.
 * - Sin empleado (negocio sin empleados): todas las del negocio.
 */
export function busyForEmployee(
  busy: BusyInterval[],
  employeeId?: string | null
): BusyInterval[] {
  if (!employeeId) return busy;
  return busy.filter((b) => b.employee_id === employeeId);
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
 * - Con empleado elegido: si tiene horario propio (filas suyas en CUALQUIER
 *   día), solo sus filas de ese día; un día sin filas propias es un día que
 *   no trabaja. Si no tiene ninguna fila, el horario del negocio (filas con
 *   `employee_id` null). Así un horario propio de «solo lunes» no vuelve al
 *   del negocio el martes.
 * - Sin empleado: solo el horario del negocio. Las filas de empleados no se
 *   mezclan con las del negocio.
 *
 * Ojo: para saber si el empleado tiene horario propio hacen falta sus filas
 * de toda la semana, no solo las del día.
 */
export function applicableWindows(
  availability: AvailabilityWindow[],
  dayOfWeek: number,
  employeeId?: string | null
): AvailabilityWindow[] {
  const ofDay = availability.filter((a) => a.day_of_week === dayOfWeek);
  const businessRows = ofDay.filter((a) => a.employee_id == null);
  if (!employeeId) return businessRows;
  const hasOwnSchedule = availability.some((a) => a.employee_id === employeeId);
  if (!hasOwnSchedule) return businessRows;
  return ofDay.filter((a) => a.employee_id === employeeId);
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
  const blocking = busyForEmployee(busy, employeeId);
  return generateSlots(windows, durationMinutes).filter(
    (slot) =>
      !overlapsBusy(slot, durationMinutes, blocking) &&
      !(now && isPastSlot(date, slot, now))
  );
}

/**
 * Horas libres con «Quien esté disponible»: las horas en que AL MENOS UN
 * empleado trabaja (su horario o el del negocio) y está libre. Sin empleados,
 * es el horario del negocio con todas sus citas.
 */
export function getAvailableSlotsAnyEmployee(params: {
  availability: AvailabilityWindow[];
  date: string;
  employeeIds: string[];
  durationMinutes: number;
  busy?: BusyInterval[];
  now?: { date: string; time: string } | null;
}): string[] {
  const { employeeIds, ...rest } = params;
  if (employeeIds.length === 0) return getAvailableSlots(rest);
  const slots = new Set<string>();
  for (const employeeId of employeeIds) {
    for (const slot of getAvailableSlots({ ...rest, employeeId })) slots.add(slot);
  }
  return [...slots].sort((a, b) => toMinutes(a) - toMinutes(b));
}

/** True si algún empleado (o, sin empleados, el negocio) trabaja ese día. */
export function hasAvailabilityOnDayAnyEmployee(
  availability: AvailabilityWindow[],
  dayOfWeek: number,
  employeeIds: string[]
): boolean {
  if (employeeIds.length === 0) return hasAvailabilityOnDay(availability, dayOfWeek, null);
  return employeeIds.some((id) => hasAvailabilityOnDay(availability, dayOfWeek, id));
}

/** Empleado candidato para la asignación automática. */
export interface AssignableEmployee {
  id: string;
  created_at?: string | null;
}

/**
 * Elige un empleado libre para [start, end) el día `date`, con su horario
 * (propio o del negocio). Criterio: el que tenga menos citas activas ese día
 * y, en empate, el más antiguo (orden de `employees`, que llega por
 * antigüedad; `created_at` desempata si viene). null si nadie está libre.
 */
export function pickFreeEmployee(params: {
  employees: AssignableEmployee[];
  availability: AvailabilityWindow[];
  date: string;
  start: string;
  end: string;
  /** Citas activas del día, con su empleado. */
  busy: BusyInterval[];
}): string | null {
  const { employees, availability, date, start, end, busy } = params;
  const s = toMinutes(start);
  const e = toMinutes(end);
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return null;
  const dayOfWeek = dayOfWeekFromDateString(date);

  const free = employees
    .map((emp, index) => ({ emp, index }))
    .filter(({ emp }) => {
      const windows = applicableWindows(availability, dayOfWeek, emp.id);
      if (!isWithinWindows(windows, start, end)) return false;
      return !overlapsBusy(start, e - s, busyForEmployee(busy, emp.id));
    })
    .map(({ emp, index }) => ({
      id: emp.id,
      index,
      createdAt: emp.created_at ?? "",
      count: busy.filter((b) => b.employee_id === emp.id).length,
    }));

  free.sort(
    (a, b) =>
      a.count - b.count ||
      (a.createdAt && b.createdAt && a.createdAt !== b.createdAt
        ? a.createdAt < b.createdAt
          ? -1
          : 1
        : a.index - b.index)
  );
  return free[0]?.id ?? null;
}

/**
 * Horario efectivo según el plan: los horarios propios de empleados son de
 * Pro. En otro plan solo cuenta el horario del negocio.
 */
export function effectiveAvailability<T extends AvailabilityWindow>(
  availability: T[],
  allowEmployeeSchedules: boolean
): T[] {
  if (allowEmployeeSchedules) return availability;
  return availability.filter((a) => a.employee_id == null);
}
