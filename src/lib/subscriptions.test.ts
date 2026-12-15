// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { mockCancel, mockGet } = vi.hoisted(() => ({
  mockCancel: vi.fn(),
  mockGet: vi.fn(),
}));

vi.mock("@/lib/paypal", () => ({
  cancelPaypalSubscription: mockCancel,
  getPaypalSubscription: mockGet,
}));

import {
  cancelSubscriptionRow,
  cancelSupersededSubscriptions,
  expireOtherPendingSubscriptions,
  isPendingStale,
  isSubscriptionInForce,
  pickCurrentSubscription,
  pickPendingSubscription,
  prepareSubscriptionForAccountClosure,
  type SubscriptionRecord,
} from "./subscriptions";

const NOW = new Date("2026-11-04T12:00:00Z").getTime();
const DAY = 24 * 60 * 60 * 1000;
const iso = (t: number) => new Date(t).toISOString();

type Update = { values: unknown; filters: [string, ...unknown[]][] };

/** Cliente falso: registra filtros y updates; el select devuelve `rows`. */
function fakeSupabase(rows: { id: string; paypal_subscription_id: string | null }[] = []) {
  const updates: Update[] = [];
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
      q.update = (values: unknown) => {
        const u: Update = { values, filters: [] };
        updates.push(u);
        const chain: any = {};
        for (const m of ["eq", "neq", "in"]) {
          chain[m] = (...args: unknown[]) => {
            u.filters.push([m, ...args]);
            return chain;
          };
        }
        chain.then = (resolve: any) => resolve({ error: null });
        return chain;
      };
      return q;
    },
  };
  return { client, updates, filters };
}

const row = (over: Partial<SubscriptionRecord>): SubscriptionRecord => ({
  id: "x",
  plan: "basic",
  status: "active",
  paypal_subscription_id: null,
  current_period_end: null,
  created_at: iso(NOW - 10 * DAY),
  ...over,
});

beforeEach(() => {
  mockCancel.mockReset();
  mockGet.mockReset();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("isSubscriptionInForce", () => {
  it("active y past_due dan acceso", () => {
    expect(isSubscriptionInForce(row({ status: "active" }), NOW)).toBe(true);
    expect(isSubscriptionInForce(row({ status: "past_due" }), NOW)).toBe(true);
  });

  it("cancelada con periodo pagado futuro da acceso; vencida no", () => {
    expect(
      isSubscriptionInForce(row({ status: "cancelled", current_period_end: iso(NOW + DAY) }), NOW)
    ).toBe(true);
    expect(
      isSubscriptionInForce(row({ status: "cancelled", current_period_end: iso(NOW - DAY) }), NOW)
    ).toBe(false);
    expect(isSubscriptionInForce(row({ status: "cancelled" }), NOW)).toBe(false);
  });

  it("pendiente de aprobación o expirada no dan acceso", () => {
    expect(isSubscriptionInForce(row({ status: "approval_pending" }), NOW)).toBe(false);
    expect(isSubscriptionInForce(row({ status: "expired" }), NOW)).toBe(false);
  });
});

describe("pickCurrentSubscription", () => {
  it("un cambio a Pro abandonado no reemplaza al Basic activo", () => {
    const basic = row({ id: "basic", plan: "basic", status: "active" });
    const pro = row({
      id: "pro",
      plan: "pro",
      status: "approval_pending",
      created_at: iso(NOW - 60_000),
    });
    expect(pickCurrentSubscription([pro, basic], NOW)?.id).toBe("basic");
  });

  it("prefiere la que cobra a una cancelada con periodo vigente", () => {
    const oldPro = row({
      id: "old",
      plan: "pro",
      status: "cancelled",
      current_period_end: iso(NOW + 5 * DAY),
      created_at: iso(NOW - 40 * DAY),
    });
    const basic = row({ id: "basic", status: "active", created_at: iso(NOW - 20 * DAY) });
    expect(pickCurrentSubscription([oldPro, basic], NOW)?.id).toBe("basic");
  });

  it("si no cobra ninguna, devuelve la cancelada con periodo pagado", () => {
    const pro = row({ id: "pro", plan: "pro", status: "cancelled", current_period_end: iso(NOW + DAY) });
    expect(pickCurrentSubscription([pro], NOW)?.id).toBe("pro");
  });

  it("sin nada vigente devuelve null", () => {
    expect(
      pickCurrentSubscription(
        [row({ status: "cancelled", current_period_end: iso(NOW - DAY) }), row({ status: "expired" })],
        NOW
      )
    ).toBeNull();
  });
});

describe("pickPendingSubscription / isPendingStale", () => {
  it("devuelve la pendiente más reciente de menos de 24 h", () => {
    const a = row({ id: "a", status: "approval_pending", created_at: iso(NOW - 2 * 60_000) });
    const b = row({ id: "b", status: "approval_pending", created_at: iso(NOW - 60_000) });
    expect(pickPendingSubscription([a, b], NOW)?.id).toBe("b");
  });

  it("una pendiente de más de 24 h está caducada", () => {
    const old = row({ status: "approval_pending", created_at: iso(NOW - 25 * 60 * 60 * 1000) });
    expect(isPendingStale(old, NOW)).toBe(true);
    expect(pickPendingSubscription([old], NOW)).toBeNull();
  });
});

describe("cancelSubscriptionRow", () => {
  it("cancela en PayPal y marca la fila como cancelada con fin de acceso ahora", async () => {
    mockCancel.mockResolvedValue(undefined);
    const { client, updates } = fakeSupabase();

    const ok = await cancelSubscriptionRow(client, { id: "s1", paypal_subscription_id: "I-1" }, "r");

    expect(ok).toBe(true);
    expect(mockCancel).toHaveBeenCalledWith("I-1", "r");
    expect(updates).toEqual([
      { values: { status: "cancelled", current_period_end: iso(NOW) }, filters: [["eq", "id", "s1"]] },
    ]);
  });

  it("con keepAccess guarda el próximo cobro de PayPal leído antes de cancelar", async () => {
    const next = "2026-12-04T10:00:00Z";
    const order: string[] = [];
    mockGet.mockImplementation(async () => {
      order.push("get");
      return { status: "ACTIVE", billing_info: { next_billing_time: next } };
    });
    mockCancel.mockImplementation(async () => {
      order.push("cancel");
    });
    const { client, updates } = fakeSupabase();

    const ok = await cancelSubscriptionRow(
      client,
      { id: "s1", paypal_subscription_id: "I-1" },
      "r",
      { keepAccess: true }
    );

    expect(ok).toBe(true);
    expect(order).toEqual(["get", "cancel"]);
    expect(updates[0].values).toEqual({
      status: "cancelled",
      current_period_end: new Date(next).toISOString(),
    });
  });

  it("con keepAccess y sin dato de PayPal usa el fin guardado si es futuro", async () => {
    mockGet.mockRejectedValue(new Error("down"));
    mockCancel.mockResolvedValue(undefined);
    const { client, updates } = fakeSupabase();
    const stored = iso(NOW + 10 * DAY);

    await cancelSubscriptionRow(
      client,
      { id: "s1", paypal_subscription_id: "I-1", current_period_end: stored },
      "r",
      { keepAccess: true }
    );

    expect(updates[0].values).toEqual({ status: "cancelled", current_period_end: stored });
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
    // El plan reemplazado deja de dar acceso en el acto.
    expect(updates).toEqual([
      {
        values: { status: "cancelled", current_period_end: iso(NOW) },
        filters: [["eq", "id", "basic"]],
      },
    ]);
  });

  it("sin otras vigentes no hace nada", async () => {
    const { client, updates } = fakeSupabase([]);

    await cancelSupersededSubscriptions(client, "biz-1", "pro");

    expect(mockCancel).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
  });
});

describe("expireOtherPendingSubscriptions", () => {
  it("caduca los demás cambios pendientes del negocio", async () => {
    const { client, updates } = fakeSupabase();

    await expireOtherPendingSubscriptions(client, "biz-1", "keep");

    expect(updates).toEqual([
      {
        values: { status: "expired" },
        filters: [
          ["eq", "business_id", "biz-1"],
          ["eq", "status", "approval_pending"],
          ["neq", "id", "keep"],
        ],
      },
    ]);
  });
});

describe("prepareSubscriptionForAccountClosure", () => {
  const pending = row({
    status: "approval_pending", paypal_subscription_id: "I-QA",
    requires_server_activation: true,
  });

  it.each(["APPROVAL_PENDING", "APPROVED"])(
    "permite cerrar sin cancelar un checkout con activación manual aún %s",
    async (state) => {
      const { client } = fakeSupabase();
      mockGet.mockResolvedValue({ status: state });
      expect(await prepareSubscriptionForAccountClosure(client, pending)).toBe(true);
      expect(mockCancel).not.toHaveBeenCalled();
    }
  );

  it("cancela una suscripción activa aunque la fila local todavía diga pendiente", async () => {
    const { client } = fakeSupabase();
    mockGet.mockResolvedValue({ status: "ACTIVE" });
    mockCancel.mockResolvedValue(undefined);
    expect(await prepareSubscriptionForAccountClosure(client, pending)).toBe(true);
    expect(mockCancel).toHaveBeenCalledWith("I-QA", expect.any(String));
  });

  it("no omite un checkout legado de activación automática ni un estado inaccesible", async () => {
    const { client } = fakeSupabase();
    mockGet.mockResolvedValue({ status: "APPROVAL_PENDING" });
    mockCancel.mockRejectedValue(new Error("PayPal 404"));
    expect(await prepareSubscriptionForAccountClosure(client, {
      ...pending, requires_server_activation: false,
    })).toBe(false);
    mockCancel.mockClear();
    mockGet.mockRejectedValue(new Error("unavailable"));
    expect(await prepareSubscriptionForAccountClosure(client, pending)).toBe(false);
    expect(mockCancel).not.toHaveBeenCalled();
  });
});

describe("suscripciones de Paddle", () => {
  const paddleSub = { id: "row1", paypal_subscription_id: null, paddle_subscription_id: "sub_p1" };
  afterEach(() => vi.unstubAllGlobals());

  const stubPaddle = (response: { ok: boolean; body: unknown }) => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: response.ok, status: response.ok ? 200 : 400, json: async () => response.body });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };

  it("cancelar el plan programa la baja y conserva el acceso hasta esa fecha", async () => {
    const fetchMock = stubPaddle({ ok: true, body: { data: { status: "active", scheduled_change: { action: "cancel", effective_at: "2026-12-25T00:00:00Z" } } } });
    const { client, updates } = fakeSupabase();
    expect(await cancelSubscriptionRow(client, paddleSub, "x", { keepAccess: true })).toBe(true);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ effective_from: "next_billing_period" });
    expect(updates[0].values).toEqual({ status: "cancelled", current_period_end: "2026-12-25T00:00:00Z" });
    expect(mockCancel).not.toHaveBeenCalled();
  });

  it("cerrar la cuenta cancela ya en Paddle", async () => {
    const fetchMock = stubPaddle({ ok: true, body: { data: { status: "canceled" } } });
    const { client } = fakeSupabase();
    expect(await prepareSubscriptionForAccountClosure(client, { ...paddleSub, status: "active" })).toBe(true);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ effective_from: "immediately" });
  });

  it("cerrar la cuenta anula un checkout de Paddle sin pagar", async () => {
    const fetchMock = stubPaddle({ ok: true, body: { data: { id: "txn_1", status: "ready" } } });
    const { client } = fakeSupabase();
    expect(await prepareSubscriptionForAccountClosure(client, {
      id: "row2", paypal_subscription_id: null, paddle_transaction_id: "txn_1", status: "approval_pending",
    })).toBe(true);
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/transactions\/txn_1$/);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ status: "canceled" });
  });

  it("cerrar la cuenta cancela ya la suscripción de un checkout que sí se pagó", async () => {
    const fetchMock = stubPaddle({ ok: true, body: { data: { id: "txn_1", status: "completed", subscription_id: "sub_9" } } });
    const { client } = fakeSupabase();
    expect(await prepareSubscriptionForAccountClosure(client, {
      id: "row2", paypal_subscription_id: null, paddle_transaction_id: "txn_1", status: "approval_pending",
    })).toBe(true);
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/subscriptions\/sub_9\/cancel$/);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ effective_from: "immediately" });
  });

  it("si Paddle falla y la suscripción sigue viva, devuelve false", async () => {
    stubPaddle({ ok: false, body: { data: { status: "active" }, error: {} } });
    const { client, updates } = fakeSupabase();
    expect(await cancelSubscriptionRow(client, paddleSub, "x")).toBe(false);
    expect(updates).toHaveLength(0);
  });
});
