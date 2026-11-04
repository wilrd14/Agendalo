import { describe, it, expect } from "vitest";
import { formatMoney, formatTotals, totalsByCurrency } from "@/lib/money";

describe("formatMoney", () => {
  it("usa el símbolo de la moneda y 2 decimales", () => {
    expect(formatMoney(800, "DOP")).toBe("RD$800.00");
    expect(formatMoney("8.333", "usd")).toBe("US$8.33");
    expect(formatMoney(1500.5, "DOP")).toBe("RD$1,500.50");
  });
});

describe("totalsByCurrency", () => {
  it("suma por moneda sin mezclar y excluye pagos no completados", () => {
    const totals = totalsByCurrency([
      { amount: 500, currency: "DOP", status: "completed" },
      { amount: 300, currency: "DOP", status: "completed" },
      { amount: 8.33, currency: "USD", status: "completed" },
      { amount: 8.33, currency: "USD", status: "completed" },
      { amount: 999, currency: "DOP", status: "refunded" },
      { amount: 999, currency: "DOP", status: "failed" },
      { amount: 999, currency: "USD", status: "pending" },
    ]);
    expect(totals).toEqual([
      { currency: "DOP", amount: 800 },
      { currency: "USD", amount: 16.66 },
    ]);
    expect(formatTotals(totals)).toBe("RD$800.00 · US$16.66");
  });

  it("pone DOP antes que USD aunque llegue después", () => {
    const totals = totalsByCurrency([
      { amount: 1, currency: "USD" },
      { amount: 2, currency: "DOP" },
    ]);
    expect(totals.map((t) => t.currency)).toEqual(["DOP", "USD"]);
  });

  it("sin pagos muestra cero en la moneda por defecto", () => {
    expect(formatTotals([], "DOP")).toBe("RD$0.00");
  });
});
