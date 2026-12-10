import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { generateIcsFile, downloadIcsFile } from "@/lib/ics";

const baseEvent = {
  uid: "tok-1-2026-03-10T00:00:00.000Z",
  summary: "Corte de cabello - Barbería Juan",
  description: "Cita reservada con Barbería Juan.",
  dtstart: "20260310T093000",
  dtend: "20260310T103000",
};

/** Splits the file into content lines and undoes RFC 5545 folding. */
function unfold(ics: string): string[] {
  return ics.replace(/\r\n /g, "").split("\r\n");
}

function prop(ics: string, name: string): string | undefined {
  return unfold(ics).find((l) => l.startsWith(`${name}:`));
}

const octets = (s: string) => new TextEncoder().encode(s).length;

describe("generateIcsFile", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-01T15:04:05.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("genera un VCALENDAR/VEVENT válido con los campos obligatorios", () => {
    const ics = generateIcsFile(baseEvent);
    const lines = unfold(ics);

    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(lines[lines.length - 1]).toBe("END:VCALENDAR");
    expect(lines).toContain("VERSION:2.0");
    expect(lines.some((l) => l.startsWith("PRODID:"))).toBe(true);
    expect(lines).toContain("BEGIN:VEVENT");
    expect(lines).toContain("END:VEVENT");
    // VEVENT queda anidado dentro de VCALENDAR
    expect(lines.indexOf("BEGIN:VEVENT")).toBeGreaterThan(0);
    expect(lines.lastIndexOf("END:VEVENT")).toBeLessThan(lines.length - 1);
  });

  it("usa CRLF como separador de líneas y no deja saltos sueltos", () => {
    const ics = generateIcsFile(baseEvent);
    expect(ics).toContain("\r\n");
    // Ningún LF sin su CR previo, ningún CR sin LF
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("incluye UID, DTSTART y DTEND tal como se pasan", () => {
    const ics = generateIcsFile(baseEvent);
    expect(prop(ics, "UID")).toBe(`UID:${baseEvent.uid}`);
    expect(prop(ics, "DTSTART")).toBe("DTSTART:20260310T093000");
    expect(prop(ics, "DTEND")).toBe("DTEND:20260310T103000");
  });

  it("DTSTAMP está en UTC con sufijo Z (RFC 5545 §3.8.7.2)", () => {
    const ics = generateIcsFile(baseEvent);
    expect(prop(ics, "DTSTAMP")).toBe("DTSTAMP:20260301T150405Z");
  });

  it("escapa comas, punto y coma y barras invertidas en SUMMARY", () => {
    const ics = generateIcsFile({
      ...baseEvent,
      summary: "Corte, barba; y cejas \\ promo",
    });
    expect(prop(ics, "SUMMARY")).toBe(
      "SUMMARY:Corte\\, barba\\; y cejas \\\\ promo"
    );
  });

  it("escapa saltos de línea (LF, CRLF y CR) en DESCRIPTION", () => {
    const ics = generateIcsFile({
      ...baseEvent,
      description: "Línea 1\nLínea 2\r\nLínea 3\rLínea 4",
    });
    expect(prop(ics, "DESCRIPTION")).toBe(
      "DESCRIPTION:Línea 1\\nLínea 2\\nLínea 3\\nLínea 4"
    );
  });

  it("incluye LOCATION escapada solo si se proporciona", () => {
    expect(prop(generateIcsFile(baseEvent), "LOCATION")).toBeUndefined();

    const ics = generateIcsFile({ ...baseEvent, location: "Calle 1, Local 2" });
    expect(prop(ics, "LOCATION")).toBe("LOCATION:Calle 1\\, Local 2");
  });

  it("incluye URL solo si se proporciona", () => {
    expect(prop(generateIcsFile(baseEvent), "URL")).toBeUndefined();

    const ics = generateIcsFile({ ...baseEvent, url: "https://agendalo.app/tok-1" });
    expect(prop(ics, "URL")).toBe("URL:https://agendalo.app/tok-1");
  });

  it("agrega dos recordatorios (24 h y 1 h antes) dentro del VEVENT", () => {
    const lines = unfold(generateIcsFile(baseEvent));
    expect(lines.filter((l) => l === "BEGIN:VALARM")).toHaveLength(2);
    expect(lines.filter((l) => l === "END:VALARM")).toHaveLength(2);
    expect(lines).toContain("TRIGGER:-P1D");
    expect(lines).toContain("TRIGGER:-PT1H");

    const firstAlarm = lines.indexOf("BEGIN:VALARM");
    expect(firstAlarm).toBeGreaterThan(lines.indexOf("BEGIN:VEVENT"));
    expect(lines.lastIndexOf("END:VALARM")).toBeLessThan(lines.indexOf("END:VEVENT"));
  });

  it("no pliega líneas cortas", () => {
    const ics = generateIcsFile(baseEvent);
    expect(ics).not.toContain("\r\n ");
  });

  it("pliega líneas largas a máximo 75 octetos y se pueden desplegar sin pérdida", () => {
    const description = "a".repeat(300);
    const ics = generateIcsFile({ ...baseEvent, description });

    const physical = ics.split("\r\n");
    for (const line of physical) {
      expect(octets(line)).toBeLessThanOrEqual(75);
    }
    // Las líneas de continuación empiezan con un espacio
    expect(physical.some((l) => l.startsWith(" a"))).toBe(true);
    expect(prop(ics, "DESCRIPTION")).toBe(`DESCRIPTION:${description}`);
  });

  it("pliega por octetos UTF-8 sin partir caracteres multibyte (acentos/emoji)", () => {
    const description = "Reservación con señal ñandú 💈 ".repeat(10);
    const ics = generateIcsFile({ ...baseEvent, description });

    for (const line of ics.split("\r\n")) {
      expect(octets(line)).toBeLessThanOrEqual(75);
      // Ningún surrogate huérfano: cada línea física es UTF-16 válido
      expect(line).toBe(line.toWellFormed());
    }
    expect(prop(ics, "DESCRIPTION")).toBe(`DESCRIPTION:${description}`);
  });
});

describe("downloadIcsFile", () => {
  let createObjectURL: ReturnType<typeof vi.fn>;
  let revokeObjectURL: ReturnType<typeof vi.fn>;
  let clickSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    createObjectURL = vi.fn(() => "blob:mock-url");
    revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
  });

  afterEach(() => {
    clickSpy.mockRestore();
  });

  it("descarga un Blob text/calendar con el nombre indicado y limpia el DOM", async () => {
    downloadIcsFile("BEGIN:VCALENDAR\r\nEND:VCALENDAR", "cita.ics");

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0][0] as Blob;
    expect(blob.type).toBe("text/calendar;charset=utf-8");
    expect(await blob.text()).toBe("BEGIN:VCALENDAR\r\nEND:VCALENDAR");

    expect(clickSpy).toHaveBeenCalledTimes(1);
    const anchor = clickSpy.mock.instances[0] as HTMLAnchorElement;
    expect(anchor.download).toBe("cita.ics");
    expect(anchor.href).toBe("blob:mock-url");
    expect(document.body.contains(anchor)).toBe(false);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-url");
  });
});
