import { describe, expect, it } from "vitest";
import { nowInTimezone } from "./business-time";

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
