import { describe, it, expect } from "vitest";
import {
  balanceDue,
  canComplete,
  canReactivate,
  hasStarted,
  isFullyPaid,
  paidInServiceCurrency,
} from "@/lib/appointment-rules";

const appt = (payments: { amount: number; currency: string; status: string; is_deposit: boolean }[], deposit_amount: number | null = null) => ({
  deposit_amount,
  services: { price: 1000, currency: "DOP" },
  payments,
});

describe("saldo de una cita", () => {
  it("sin pagos el saldo es el precio", () => {
    expect(balanceDue(appt([]))).toBe(1000);
    expect(isFullyPaid(appt([]))).toBe(false);
  });

  it("resta los pagos manuales completados en la moneda del servicio", () => {
    const a = appt([
      { amount: 400, currency: "DOP", status: "completed", is_deposit: false },
      { amount: 999, currency: "DOP", status: "failed", is_deposit: false },
    ]);
    expect(paidInServiceCurrency(a)).toBe(400);
    expect(balanceDue(a)).toBe(600);
  });

  it("un depósito de PayPal en USD cuenta por su monto local", () => {
    const a = appt([{ amount: 3.33, currency: "USD", status: "completed", is_deposit: true }], 200);
    expect(balanceDue(a)).toBe(800);
  });

  it("un depósito reembolsado ya no cuenta", () => {
    const a = appt([{ amount: 3.33, currency: "USD", status: "refunded", is_deposit: true }], 200);
    expect(balanceDue(a)).toBe(1000);
  });

  it("un pago completo por PayPal deja la cita pagada", () => {
    const a = appt([{ amount: 16.66, currency: "USD", status: "completed", is_deposit: false }]);
    expect(balanceDue(a)).toBe(0);
    expect(isFullyPaid(a)).toBe(true);
  });

  it("nunca devuelve saldo negativo", () => {
    const a = appt([{ amount: 1500, currency: "DOP", status: "completed", is_deposit: false }]);
    expect(balanceDue(a)).toBe(0);
  });
});

describe("estados según la hora del negocio", () => {
  const now = { date: "2026-03-10", time: "10:00" };

  it("hasStarted compara fecha y hora de inicio", () => {
    expect(hasStarted({ date: "2026-03-09", start_time: "23:00:00" }, now)).toBe(true);
    expect(hasStarted({ date: "2026-03-10", start_time: "10:00:00" }, now)).toBe(true);
    expect(hasStarted({ date: "2026-03-10", start_time: "10:30:00" }, now)).toBe(false);
    expect(hasStarted({ date: "2026-03-11", start_time: "08:00:00" }, now)).toBe(false);
  });

  it("Completar solo para confirmadas que ya empezaron", () => {
    expect(canComplete({ status: "confirmed", date: "2026-03-10", start_time: "09:00" }, now)).toBe(true);
    expect(canComplete({ status: "confirmed", date: "2026-03-10", start_time: "11:00" }, now)).toBe(false);
    expect(canComplete({ status: "pending", date: "2026-03-09", start_time: "09:00" }, now)).toBe(false);
  });

  it("Reactivar no se ofrece en citas pasadas ni en canceladas con depósito reembolsado", () => {
    const future = { date: "2026-03-12", start_time: "09:00" };
    expect(canReactivate({ ...future, status: "cancelled", deposit_status: null }, now)).toBe(true);
    expect(canReactivate({ ...future, status: "cancelled", deposit_status: "refunded" }, now)).toBe(false);
    expect(canReactivate({ date: "2026-03-09", start_time: "09:00", status: "cancelled", deposit_status: null }, now)).toBe(false);
    expect(canReactivate({ ...future, status: "pending", deposit_status: null }, now)).toBe(false);
  });
});
