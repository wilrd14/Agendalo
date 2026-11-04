import { describe, expect, it } from "vitest";
import { formatTime, minutesUntil, nowInTimezone } from "./business-time";

describe("formatTime", () => {
  it("quita los segundos de los TIME de Postgres", () => {
    expect(formatTime("11:00:00")).toBe("11:00");
    expect(formatTime("9:30")).toBe("09:30");
    expect(formatTime(null)).toBe("");
  });
});

describe("minutesUntil", () => {
  const now = { date: "2026-11-09", time: "10:00" };
  it("cuenta los minutos que faltan, cruzando días y meses", () => {
    expect(minutesUntil("2026-11-09", "11:30:00", now)).toBe(90);
    expect(minutesUntil("2026-11-10", "10:00", now)).toBe(24 * 60);
    expect(minutesUntil("2026-12-01", "10:00", { date: "2026-11-30", time: "09:00" })).toBe(25 * 60);
  });
  it("es negativo si ya pasó", () => {
    expect(minutesUntil("2026-11-09", "09:00", now)).toBe(-60);
  });
});

describe("nowInTimezone", () => {
  it("devuelve la fecha y hora locales del negocio, no las de UTC", () => {
    // 3 nov 2026, 01:30 UTC = 2 nov 2026, 21:30 en Santo Domingo (UTC-4)
    const now = new Date("2026-11-03T01:30:00Z");
    expect(nowInTimezone("America/Santo_Domingo", now)).toEqual({
      date: "2026-11-02",
      time: "21:30",
    });
  });

  it("usa Santo Domingo si la zona horaria no es válida o falta", () => {
    const now = new Date("2026-11-03T01:30:00Z");
    expect(nowInTimezone("Zona/Inventada", now).date).toBe("2026-11-02");
    expect(nowInTimezone(null, now).date).toBe("2026-11-02");
  });

  it("formatea la medianoche como 00:00", () => {
    const now = new Date("2026-11-03T04:00:00Z");
    expect(nowInTimezone("America/Santo_Domingo", now).time).toBe("00:00");
  });
});
