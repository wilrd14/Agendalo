// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockCancel, mockGet } = vi.hoisted(() => ({
  mockCancel: vi.fn(),
  mockGet: vi.fn(),
}));

vi.mock("@/lib/paypal", () => ({
  cancelPaypalSubscription: mockCancel,
  getPaypalSubscription: mockGet,
}));

import { cancelSubscriptionRow, cancelSupersededSubscriptions } from "./subscriptions";

/** Cliente falso: registra filtros y updates; el select devuelve `rows`. */
function fakeSupabase(rows: { id: string; paypal_subscription_id: string | null }[] = []) {
  const updates: { values: unknown; id: unknown }[] = [];
  const filters: [string, ...unknown[]][] = [];
  const client: any = {
    from: () => {
      const q: any = {};
      for (const m of ["select", "eq", "in", "neq"]) {
        q[m] = vi.fn((...args: unknown[]) => {
          filters.push([m, ...args]);
          return q;
        });
      }
      q.then = (resolve: any) => resolve({ data: rows, error: null });
      q.update = (values: unknown) => ({
        eq: async (_col: string, id: unknown) => {
          updates.push({ values, id });
          return { error: null };
        },
      });
      return q;
    },
  };
  return { client, updates, filters };
}

beforeEach(() => {
  mockCancel.mockReset();
  mockGet.mockReset();
});

describe("cancelSubscriptionRow", () => {
  it("cancela en PayPal y marca la fila como cancelada", async () => {
    mockCancel.mockResolvedValue(undefined);
    const { client, updates } = fakeSupabase();

    const ok = await cancelSubscriptionRow(client, { id: "s1", paypal_subscription_id: "I-1" }, "r");

    expect(ok).toBe(true);
    expect(mockCancel).toHaveBeenCalledWith("I-1", "r");
    expect(updates).toEqual([{ values: { status: "cancelled" }, id: "s1" }]);
  });

  it("si PayPal ya la tenía cancelada, igual la marca", async () => {
    mockCancel.mockRejectedValue(new Error("422"));
    mockGet.mockResolvedValue({ status: "CANCELLED" });
    const { client, updates } = fakeSupabase();

    const ok = await cancelSubscriptionRow(client, { id: "s1", paypal_subscription_id: "I-1" }, "r");

    expect(ok).toBe(true);
    expect(updates).toHaveLength(1);
  });

  it("si sigue activa en PayPal, no la marca y devuelve false", async () => {
    mockCancel.mockRejectedValue(new Error("500"));
    mockGet.mockResolvedValue({ status: "ACTIVE" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { client, updates } = fakeSupabase();

    const ok = await cancelSubscriptionRow(client, { id: "s1", paypal_subscription_id: "I-1" }, "r");

    expect(ok).toBe(false);
    expect(updates).toHaveLength(0);
  });

  it("una fila sin id de PayPal solo se marca", async () => {
    const { client, updates } = fakeSupabase();

    const ok = await cancelSubscriptionRow(client, { id: "s1", paypal_subscription_id: null }, "r");

    expect(ok).toBe(true);
    expect(mockCancel).not.toHaveBeenCalled();
    expect(updates).toHaveLength(1);
  });
});

describe("cancelSupersededSubscriptions", () => {
  it("da de baja las otras vigentes del negocio y conserva la nueva", async () => {
    mockCancel.mockResolvedValue(undefined);
    const { client, updates, filters } = fakeSupabase([
      { id: "basic", paypal_subscription_id: "I-BASIC" },
    ]);

    await cancelSupersededSubscriptions(client, "biz-1", "pro");

    expect(filters).toContainEqual(["eq", "business_id", "biz-1"]);
    expect(filters).toContainEqual(["in", "status", ["active", "past_due"]]);
    expect(filters).toContainEqual(["neq", "id", "pro"]);
    expect(mockCancel).toHaveBeenCalledWith("I-BASIC", "Cambio de plan en Agendalo");
    expect(updates).toEqual([{ values: { status: "cancelled" }, id: "basic" }]);
  });

  it("sin otras vigentes no hace nada", async () => {
    const { client, updates } = fakeSupabase([]);

    await cancelSupersededSubscriptions(client, "biz-1", "pro");

    expect(mockCancel).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
  });
});
