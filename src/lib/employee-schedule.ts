import { intervalsOverlap, minutesToTime, toMinutes } from "@/lib/availability";

/**
 * Horario propio de un empleado: utilidades puras que comparten el diálogo de
 * Empleados y la ruta POST /api/employees/schedule.
 */

/** Días en el orden en que se muestran (lunes primero). */
export const SCHEDULE_DAYS = [
  { value: 1, label: "Lunes" },
  { value: 2, label: "Martes" },
  { value: 3, label: "Miércoles" },
  { value: 4, label: "Jueves" },
  { value: 5, label: "Viernes" },
  { value: 6, label: "Sábado" },
  { value: 0, label: "Domingo" },
] as const;

export interface ScheduleWindow {
  day_of_week: number;
  /** "HH:MM" en 24 h. */
  start_time: string;
  end_time: string;
}

export interface TimeRange {
  start: string;
  end: string;
}

/** Franjas por día (clave: day_of_week). Un día sin franjas no se trabaja. */
export type WeekSchedule = Record<number, TimeRange[]>;

/** Horas que se pueden elegir: cada 15 min, de 00:00 a 23:45, en 24 h. */
export const TIME_OPTIONS: string[] = Array.from({ length: 96 }, (_, i) =>
  minutesToTime(i * 15)
);

/** Filas de availability → franjas por día, ordenadas y en "HH:MM". */
export function windowsToWeek(
  rows: { day_of_week: number; start_time: string; end_time: string }[]
): WeekSchedule {
  const week: WeekSchedule = {};
  for (const d of SCHEDULE_DAYS) week[d.value] = [];
  for (const r of rows) {
    (week[r.day_of_week] ??= []).push({
      start: r.start_time.slice(0, 5),
      end: r.end_time.slice(0, 5),
    });
  }
  for (const key of Object.keys(week)) {
    week[Number(key)].sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
  }
  return week;
}

/** Franjas por día → filas para guardar. */
export function weekToWindows(week: WeekSchedule): ScheduleWindow[] {
  return SCHEDULE_DAYS.flatMap((d) =>
    (week[d.value] ?? []).map((r) => ({
      day_of_week: d.value,
      start_time: r.start,
      end_time: r.end,
    }))
  );
}

const DAY_LABEL: Record<number, string> = Object.fromEntries(
  SCHEDULE_DAYS.map((d) => [d.value, d.label])
);

/**
 * Mensaje del primer problema del horario, o null si es válido: al menos una
 * franja, cada una con fin después del inicio y sin solaparse con otra del
 * mismo día.
 */
export function validateScheduleWindows(windows: ScheduleWindow[]): string | null {
  if (windows.length === 0) {
    return "Marca al menos un día con horario, o vuelve al horario del negocio.";
  }
  for (const w of windows) {
    const s = toMinutes(w.start_time);
    const e = toMinutes(w.end_time);
    if (Number.isNaN(s) || Number.isNaN(e)) return "Revisa las horas del horario.";
    if (e <= s) {
      return `${DAY_LABEL[w.day_of_week] ?? "Un día"}: la hora de fin debe ser después de la de inicio.`;
    }
  }
  for (const d of SCHEDULE_DAYS) {
    const ofDay = windows.filter((w) => w.day_of_week === d.value);
    for (let i = 0; i < ofDay.length; i++) {
      for (let j = i + 1; j < ofDay.length; j++) {
        if (
          intervalsOverlap(
            toMinutes(ofDay[i].start_time),
            toMinutes(ofDay[i].end_time),
            toMinutes(ofDay[j].start_time),
            toMinutes(ofDay[j].end_time)
          )
        ) {
          return `${d.label}: hay franjas que se solapan.`;
        }
      }
    }
  }
  return null;
}
