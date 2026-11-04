import { describe, it, expect } from "vitest";
import {
  applicableWindows,
  dayOfWeekFromDateString,
  generateSlots,
  getAvailableSlots,
  hasAvailabilityOnDay,
  isPastSlot,
  isWithinWindows,
  overlapsBusy,
  toMinutes,
  minutesToTime,
  slotStepMinutes,
  busyForEmployee,
  effectiveAvailability,
  getAvailableSlotsAnyEmployee,
  hasAvailabilityOnDayAnyEmployee,
  pickFreeEmployee,
  type AvailabilityWindow,
} from "@/lib/availability";

// 2026-11-09 es lunes (day_of_week 1).
const MONDAY = "2026-11-09";

const business: AvailabilityWindow[] = [
  { day_of_week: 1, start_time: "09:00:00", end_time: "12:00:00", employee_id: null },
  { day_of_week: 2, start_time: "09:00:00", end_time: "17:00:00", employee_id: null },
];
const ana: AvailabilityWindow[] = [
  { day_of_week: 1, start_time: "14:00:00", end_time: "16:00:00", employee_id: "emp-ana" },
];
const all = [...business, ...ana];

describe("toMinutes / minutesToTime", () => {
  it("convierte HH:MM y HH:MM:SS", () => {
    expect(toMinutes("09:30")).toBe(570);
    expect(toMinutes("09:30:00")).toBe(570);
    expect(minutesToTime(570)).toBe("09:30");
  });

  it("devuelve NaN con horas inválidas", () => {
    expect(toMinutes("9h")).toBeNaN();
    expect(toMinutes("10:75")).toBeNaN();
  });
});

describe("dayOfWeekFromDateString", () => {
  it("no depende de la zona horaria", () => {
    expect(dayOfWeekFromDateString(MONDAY)).toBe(1);
    expect(dayOfWeekFromDateString("2026-11-08")).toBe(0);
  });
});

describe("applicableWindows (regla de horario)", () => {
  it("sin empleado usa solo las filas del negocio, sin mezclar las de empleados", () => {
    expect(applicableWindows(all, 1)).toEqual([business[0]]);
    expect(applicableWindows(all, 1, null)).toEqual([business[0]]);
  });

  it("trata employee_id ausente como horario del negocio", () => {
    const legacy = [{ day_of_week: 1, start_time: "09:00", end_time: "10:00" }];
    expect(applicableWindows(legacy, 1)).toEqual(legacy);
  });

  it("con empleado usa sus filas propias si tiene ese día", () => {
    expect(applicableWindows(all, 1, "emp-ana")).toEqual(ana);
  });

  it("con empleado sin horario propio usa el horario del negocio", () => {
    expect(applicableWindows(all, 1, "emp-otro")).toEqual([business[0]]);
    expect(applicableWindows(all, 2, "emp-otro")).toEqual([business[1]]);
  });

  it("con horario propio, un día sin filas suyas no trabaja (no vuelve al del negocio)", () => {
    expect(applicableWindows(all, 2, "emp-ana")).toEqual([]);
    expect(hasAvailabilityOnDay(all, 2, "emp-ana")).toBe(false);
  });

  it("hasAvailabilityOnDay sigue la misma regla", () => {
    expect(hasAvailabilityOnDay(all, 1)).toBe(true);
    expect(hasAvailabilityOnDay(all, 3)).toBe(false);
    expect(hasAvailabilityOnDay(ana, 1)).toBe(false);
    expect(hasAvailabilityOnDay(ana, 1, "emp-ana")).toBe(true);
  });
});

describe("generateSlots", () => {
  it("genera horas cada 30 min, solo si el servicio completo cabe antes del cierre", () => {
    expect(generateSlots([business[0]], 60)).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00"]);
    expect(generateSlots([business[0]], 50)).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00"]);
    expect(generateSlots([business[0]], 240)).toEqual([]);
  });

  it("un servicio largo (Tinte, 90 min) no salta de 90 en 90", () => {
    expect(generateSlots([business[0]], 90)).toEqual(["09:00", "09:30", "10:00", "10:30"]);
  });

  it("servicios de menos de 30 min van cada 15", () => {
    expect(slotStepMinutes(20)).toBe(15);
    expect(slotStepMinutes(30)).toBe(30);
    const slots = generateSlots([business[0]], 20);
    expect(slots.slice(0, 3)).toEqual(["09:00", "09:15", "09:30"]);
    expect(slots[slots.length - 1]).toBe("11:30");
  });

  it("une varias franjas del día, ordenadas y sin duplicados", () => {
    const split: AvailabilityWindow[] = [
      { day_of_week: 1, start_time: "14:00", end_time: "15:00" },
      { day_of_week: 1, start_time: "09:00", end_time: "10:00" },
      { day_of_week: 1, start_time: "09:00", end_time: "10:00" },
    ];
    expect(generateSlots(split, 30)).toEqual(["09:00", "09:30", "14:00", "14:30"]);
  });

  it("no genera nada con duración inválida", () => {
    expect(generateSlots([business[0]], 0)).toEqual([]);
  });
});

describe("overlapsBusy", () => {
  const busy = [{ start: "10:00:00", end: "11:00:00" }];

  it("detecta solapes parciales y totales", () => {
    expect(overlapsBusy("09:30", 60, busy)).toBe(true);
    expect(overlapsBusy("10:00", 60, busy)).toBe(true);
    expect(overlapsBusy("10:30", 15, busy)).toBe(true);
  });

  it("los intervalos son semiabiertos: tocarse no es solaparse", () => {
    expect(overlapsBusy("09:00", 60, busy)).toBe(false);
    expect(overlapsBusy("11:00", 60, busy)).toBe(false);
  });
});

describe("isPastSlot", () => {
  const now = { date: MONDAY, time: "10:15" };

  it("días anteriores y posteriores", () => {
    expect(isPastSlot("2026-11-08", "23:00", now)).toBe(true);
    expect(isPastSlot("2026-11-10", "08:00", now)).toBe(false);
  });

  it("hoy: pasada si empieza antes o justo ahora", () => {
    expect(isPastSlot(MONDAY, "10:00", now)).toBe(true);
    expect(isPastSlot(MONDAY, "10:15", now)).toBe(true);
    expect(isPastSlot(MONDAY, "10:30", now)).toBe(false);
  });
});

describe("isWithinWindows", () => {
  it("la cita debe caber entera en una franja", () => {
    expect(isWithinWindows([business[0]], "09:00", "10:00")).toBe(true);
    expect(isWithinWindows([business[0]], "11:00", "12:00")).toBe(true);
    expect(isWithinWindows([business[0]], "11:30", "12:30")).toBe(false);
    expect(isWithinWindows([business[0]], "08:30", "09:30")).toBe(false);
    expect(isWithinWindows([], "09:00", "10:00")).toBe(false);
  });

  it("rechaza intervalos vacíos o inválidos", () => {
    expect(isWithinWindows([business[0]], "10:00", "10:00")).toBe(false);
    expect(isWithinWindows([business[0]], "xx", "10:00")).toBe(false);
  });
});

describe("getAvailableSlots", () => {
  it("quita las horas ocupadas según la duración del servicio", () => {
    expect(
      getAvailableSlots({
        availability: all,
        date: MONDAY,
        durationMinutes: 60,
        busy: [{ start: "10:30", end: "11:00" }],
      })
    ).toEqual(["09:00", "09:30", "11:00"]);
  });

  it("oculta las horas pasadas si el día es hoy en la zona del negocio", () => {
    expect(
      getAvailableSlots({
        availability: all,
        date: MONDAY,
        durationMinutes: 60,
        now: { date: MONDAY, time: "09:05" },
      })
    ).toEqual(["09:30", "10:00", "10:30", "11:00"]);
  });

  it("no oculta nada en un día futuro", () => {
    expect(
      getAvailableSlots({
        availability: all,
        date: MONDAY,
        durationMinutes: 60,
        now: { date: "2026-11-08", time: "23:59" },
      })
    ).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00"]);
  });

  it("con empleado elegido usa su horario propio", () => {
    expect(
      getAvailableSlots({
        availability: all,
        date: MONDAY,
        employeeId: "emp-ana",
        durationMinutes: 60,
      })
    ).toEqual(["14:00", "14:30", "15:00"]);
  });

  it("con empleado sin horario propio cae al horario del negocio (bug 3)", () => {
    expect(
      getAvailableSlots({
        availability: business,
        date: MONDAY,
        employeeId: "emp-sin-horario",
        durationMinutes: 60,
      })
    ).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00"]);
  });
});

describe("solape por empleado", () => {
  const busy = [
    { start: "09:00", end: "10:00", employee_id: "emp-ana" },
    { start: "10:00", end: "11:00", employee_id: "emp-luis" },
    { start: "11:00", end: "12:00", employee_id: null },
  ];

  it("busyForEmployee: con empleado solo sus citas; sin empleado, todas", () => {
    expect(busyForEmployee(busy, "emp-ana")).toEqual([busy[0]]);
    expect(busyForEmployee(busy, null)).toEqual(busy);
  });

  it("getAvailableSlots con empleado ignora las citas de otros y las sin empleado", () => {
    expect(
      getAvailableSlots({
        availability: business,
        date: MONDAY,
        employeeId: "emp-luis",
        durationMinutes: 60,
        busy,
      })
    ).toEqual(["09:00", "11:00"]);
  });
});

describe("«Quien esté disponible»", () => {
  it("une las horas en que al menos un empleado trabaja y está libre", () => {
    expect(
      getAvailableSlotsAnyEmployee({
        availability: all,
        date: MONDAY,
        employeeIds: ["emp-ana", "emp-luis"],
        durationMinutes: 60,
        busy: [
          { start: "09:00", end: "10:00", employee_id: "emp-luis" },
          { start: "14:00", end: "15:00", employee_id: "emp-ana" },
        ],
      })
    ).toEqual(["10:00", "10:30", "11:00", "15:00"]);
  });

  it("una hora ocupada por todos desaparece", () => {
    expect(
      getAvailableSlotsAnyEmployee({
        availability: business,
        date: MONDAY,
        employeeIds: ["a", "b"],
        durationMinutes: 60,
        busy: [
          { start: "09:00", end: "10:00", employee_id: "a" },
          { start: "09:00", end: "10:00", employee_id: "b" },
        ],
      })
    ).toEqual(["10:00", "10:30", "11:00"]);
  });

  it("sin empleados usa el horario del negocio y todas sus citas", () => {
    expect(
      getAvailableSlotsAnyEmployee({
        availability: business,
        date: MONDAY,
        employeeIds: [],
        durationMinutes: 60,
        busy: [{ start: "09:00", end: "10:00", employee_id: "x" }],
      })
    ).toEqual(["10:00", "10:30", "11:00"]);
  });

  it("hasAvailabilityOnDayAnyEmployee mira el horario de cada empleado", () => {
    const onlyAnaSunday: AvailabilityWindow[] = [
      { day_of_week: 0, start_time: "09:00", end_time: "12:00", employee_id: "emp-ana" },
    ];
    expect(hasAvailabilityOnDayAnyEmployee(onlyAnaSunday, 0, ["emp-ana", "emp-luis"])).toBe(true);
    expect(hasAvailabilityOnDayAnyEmployee(onlyAnaSunday, 0, ["emp-luis"])).toBe(false);
    expect(hasAvailabilityOnDayAnyEmployee(business, 1, [])).toBe(true);
  });
});

describe("pickFreeEmployee", () => {
  const team = [
    { id: "emp-ana", created_at: "2026-01-01T00:00:00Z" },
    { id: "emp-luis", created_at: "2026-02-01T00:00:00Z" },
  ];

  it("elige al que tiene menos citas ese día", () => {
    expect(
      pickFreeEmployee({
        employees: team,
        availability: business,
        date: MONDAY,
        start: "10:00",
        end: "11:00",
        busy: [{ start: "09:00", end: "10:00", employee_id: "emp-ana" }],
      })
    ).toBe("emp-luis");
  });

  it("en empate elige al más antiguo", () => {
    expect(
      pickFreeEmployee({
        employees: [...team].reverse(),
        availability: business,
        date: MONDAY,
        start: "10:00",
        end: "11:00",
        busy: [],
      })
    ).toBe("emp-ana");
  });

  it("salta al que está ocupado o no trabaja a esa hora", () => {
    expect(
      pickFreeEmployee({
        employees: team,
        availability: all,
        date: MONDAY,
        start: "10:00",
        end: "11:00",
        busy: [],
      })
    ).toBe("emp-luis");
    expect(
      pickFreeEmployee({
        employees: team,
        availability: business,
        date: MONDAY,
        start: "10:00",
        end: "11:00",
        busy: [{ start: "10:30", end: "11:30", employee_id: "emp-ana" }],
      })
    ).toBe("emp-luis");
  });

  it("las citas sin empleado no bloquean a nadie", () => {
    expect(
      pickFreeEmployee({
        employees: team,
        availability: business,
        date: MONDAY,
        start: "10:00",
        end: "11:00",
        busy: [{ start: "10:00", end: "11:00", employee_id: null }],
      })
    ).toBe("emp-ana");
  });

  it("null si nadie está libre", () => {
    expect(
      pickFreeEmployee({
        employees: team,
        availability: business,
        date: MONDAY,
        start: "10:00",
        end: "11:00",
        busy: [
          { start: "10:00", end: "11:00", employee_id: "emp-ana" },
          { start: "10:00", end: "11:00", employee_id: "emp-luis" },
        ],
      })
    ).toBeNull();
  });
});

describe("effectiveAvailability", () => {
  it("fuera de Pro ignora los horarios propios de empleados", () => {
    expect(effectiveAvailability(all, false)).toEqual(business);
    expect(effectiveAvailability(all, true)).toEqual(all);
  });
});
