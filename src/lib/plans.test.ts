// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/paypal", () => ({
  cancelPaypalSubscription: vi.fn(),
  getPaypalSubscription: vi.fn(),
}));

import { getActiveBusinessPlan, getPayPalEligibility } from "./plans";

const NOW = new Date("2026-11-04T12:00:00Z").getTime();
const DAY = 24 * 60 * 60 * 1000;
const iso = (t: number) => new Date(t).toISOString();

/** Cliente falso: el select filtra por `status in (...)` como haría la BD. */
function fakeSupabase(rows: Record<string, unknown>[]) {
  return {
    from: () => {
      let statuses: string[] | null = null;
      const q: any = {};
      for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
      q.in = (_col: string, values: string[]) => {
        statuses = values;
        return q;
      };
      q.then = (resolve: any) =>
        resolve({
          data: rows.filter((r) => !statuses || statuses.includes(r.status as string)),
          error: null,
        });
      return q;
    },
  } as any;
}

const sub = (over: Record<string, unknown>) => ({
  id: "s",
  plan: "pro",
  status: "active",
  paypal_subscription_id: "I-1",
  current_period_end: iso(NOW + 20 * DAY),
  created_at: iso(NOW - 10 * DAY),
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("getActiveBusinessPlan", () => {
  it("la cancelada con periodo pagado conserva el plan", async () => {
    const supabase = fakeSupabase([
      sub({ status: "cancelled", current_period_end: iso(NOW + 30 * DAY) }),
    ]);
    expect(await getActiveBusinessPlan(supabase, "b")).toBe("pro");
  });

  it("vencido el periodo de una cancelada, queda sin plan", async () => {
    const supabase = fakeSupabase([
      sub({ status: "cancelled", current_period_end: iso(NOW - DAY) }),
    ]);
    expect(await getActiveBusinessPlan(supabase, "b")).toBeNull();
  });

  it("ignora el cambio pendiente de aprobación", async () => {
    const supabase = fakeSupabase([
      sub({ id: "p", status: "approval_pending", created_at: iso(NOW - 60_000) }),
      sub({ id: "b", plan: "basic" }),
    ]);
    expect(await getActiveBusinessPlan(supabase, "b")).toBe("basic");
  });
});

describe("getPayPalEligibility", () => {
  const newBusiness = { id: "b", created_at: iso(NOW - 3 * DAY) };

  it("negocio nuevo sin historial: prueba gratis", async () => {
    const r = await getPayPalEligibility(fakeSupabase([]), newBusiness);
    expect(r).toMatchObject({ allowed: true, onTrial: true, plan: null });
  });

  it("un cambio abandonado (expired) no quita la prueba", async () => {
    const r = await getPayPalEligibility(
      fakeSupabase([sub({ status: "expired" })]),
      newBusiness
    );
    expect(r.onTrial).toBe(true);
  });

  it("quien ya pagó y su periodo venció no vuelve a la prueba", async () => {
    const r = await getPayPalEligibility(
      fakeSupabase([sub({ status: "cancelled", current_period_end: iso(NOW - DAY) })]),
      newBusiness
    );
    expect(r).toEqual({ allowed: false, plan: null, onTrial: false, trialEndsAt: null });
  });

  it("Pro cancelado con periodo vigente sigue cobrando por PayPal", async () => {
    const r = await getPayPalEligibility(
      fakeSupabase([sub({ status: "cancelled" })]),
      newBusiness
    );
    expect(r).toMatchObject({ allowed: true, plan: "pro", onTrial: false });
  });

  it("Basic no permite PayPal", async () => {
    const r = await getPayPalEligibility(fakeSupabase([sub({ plan: "basic" })]), newBusiness);
    expect(r).toMatchObject({ allowed: false, plan: "basic" });
  });
});
