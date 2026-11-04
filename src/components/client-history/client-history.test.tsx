import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import ClientHistory, { splitAppointments, type HistoryAppointment } from "./client-history";

// 9 nov 2026, 10:00 en Santo Domingo (UTC-4).
const NOW = new Date("2026-11-09T14:00:00Z");
const biz = { name: "Salón Rosa", slug: "salon-rosa", phone: "809-555-0101", timezone: "America/Santo_Domingo" };

function appt(over: Partial<HistoryAppointment>): HistoryAppointment {
  return {
    id: "a",
    date: "2026-11-12",
    start_time: "11:00:00",
    end_time: "12:30:00",
    status: "confirmed",
    cancel_token: "tok-a",
    services: { name: "Tinte" },
    businesses: biz,
    ...over,
  };
}

const list = [
  appt({ id: "lejana", date: "2026-11-20", cancel_token: "tok-lejana" }),
  appt({ id: "cercana", date: "2026-11-12", cancel_token: "tok-cercana" }),
  appt({ id: "manana", date: "2026-11-10", start_time: "09:00:00", cancel_token: "tok-manana" }),
  appt({ id: "pasada", date: "2026-11-01", status: "completed" }),
  appt({ id: "cancelada", date: "2026-11-25", status: "cancelled" }),
  appt({ id: "hoy-temprano", date: "2026-11-09", start_time: "08:00:00" }),
];

describe("splitAppointments", () => {
  it("separa próximas y pasadas en la zona del negocio y las ordena", () => {
    const { upcoming, past } = splitAppointments(list, NOW);
    expect(upcoming.map((r) => r.id)).toEqual(["manana", "cercana", "lejana"]);
    expect(past.map((r) => r.id)).toEqual(["cancelada", "hoy-temprano", "pasada"]);
  });
});

describe("ClientHistory", () => {
  it("muestra horas sin segundos y el enlace de cancelar solo cuando aplica", () => {
    render(<ClientHistory appointments={list} now={NOW} />);
    expect(screen.queryByText(/11:00:00/)).not.toBeInTheDocument();

    const links = screen.getAllByRole("link", { name: "Cancelar cita" });
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/cancelar/tok-cercana",
      "/cancelar/tok-lejana",
    ]);
    // Mañana a las 9:00 faltan menos de 24 h: se pide escribir al negocio.
    expect(screen.getByText(/Menos de 24 h/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "809-555-0101" })).toHaveAttribute(
      "href",
      "tel:8095550101"
    );

    const pasadas = screen.getByRole("region", { name: /Pasadas/ });
    expect(within(pasadas).queryByRole("link", { name: "Cancelar cita" })).not.toBeInTheDocument();
  });

  it("estado vacío", () => {
    render(<ClientHistory appointments={[]} now={NOW} />);
    expect(screen.getByText(/No tienes citas próximas/)).toBeInTheDocument();
  });
});
