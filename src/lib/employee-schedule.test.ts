import { describe, it, expect } from "vitest";
import {
  TIME_OPTIONS,
  validateScheduleWindows,
  weekToWindows,
  windowsToWeek,
} from "@/lib/employee-schedule";

describe("employee-schedule", () => {
  it("las horas van en 24 h, cada 15 min", () => {
    expect(TIME_OPTIONS[0]).toBe("00:00");
    expect(TIME_OPTIONS).toContain("13:30");
    expect(TIME_OPTIONS[TIME_OPTIONS.length - 1]).toBe("23:45");
  });

  it("windowsToWeek agrupa por día, ordena y quita los segundos", () => {
    const week = windowsToWeek([
      { day_of_week: 1, start_time: "14:00:00", end_time: "18:00:00" },
      { day_of_week: 1, start_time: "09:00:00", end_time: "13:00:00" },
    ]);
    expect(week[1]).toEqual([
      { start: "09:00", end: "13:00" },
      { start: "14:00", end: "18:00" },
    ]);
    expect(week[0]).toEqual([]);
  });

  it("weekToWindows vuelve a filas, lunes primero", () => {
    expect(
      weekToWindows({ 0: [{ start: "10:00", end: "12:00" }], 1: [{ start: "09:00", end: "13:00" }] })
    ).toEqual([
      { day_of_week: 1, start_time: "09:00", end_time: "13:00" },
      { day_of_week: 0, start_time: "10:00", end_time: "12:00" },
    ]);
  });

  it("validateScheduleWindows", () => {
    expect(validateScheduleWindows([])).toMatch(/al menos un día/);
    expect(
      validateScheduleWindows([{ day_of_week: 2, start_time: "18:00", end_time: "09:00" }])
    ).toBe("Martes: la hora de fin debe ser después de la de inicio.");
    expect(
      validateScheduleWindows([
        { day_of_week: 1, start_time: "09:00", end_time: "13:00" },
        { day_of_week: 1, start_time: "12:00", end_time: "18:00" },
      ])
    ).toBe("Lunes: hay franjas que se solapan.");
    expect(
      validateScheduleWindows([
        { day_of_week: 1, start_time: "09:00", end_time: "13:00" },
        { day_of_week: 1, start_time: "13:00", end_time: "18:00" },
      ])
    ).toBeNull();
  });
});
