import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("PADDLE_PRICE_BASIC", "pri_basic");
vi.stubEnv("PADDLE_PRICE_PRO", "pri_pro");

const {
  changePaddlePlan,
  confirmPaddleTransaction,
  createPaddleCheckoutTransaction,
  mapPaddleSubscription,
  paddlePlanChangeKind,
  paddlePlanOf,
  previewPaddlePlanChange,
  verifyPaddleSignature,
} = await import("@/lib/paddle");

/** Responde a cada llamada a la API de Paddle según la ruta. */
function stubPaddle(routes: Record<string, unknown>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    const key = `${init?.method ?? "GET"} ${path}`;
    if (!(key in routes)) return { ok: false, status: 404, json: async () => ({ error: { code: "not_found" } }) };
    return { ok: true, status: 200, json: async () => ({ data: routes[key] }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
const bodyOf = (fetchMock: ReturnType<typeof stubPaddle>, i = 0) =>
  JSON.parse((fetchMock.mock.calls[i][1] as RequestInit).body as string);

const secret = "pdl_ntfset_test";
const body = '{"event_type":"subscription.activated"}';
const now = 1_700_000_000_000;
const sign = (ts: number, b = body) =>
  `ts=${ts};h1=${createHmac("sha256", secret).update(`${ts}:${b}`).digest("hex")}`;

describe("verifyPaddleSignature", () => {
  const ts = now / 1000;
  it("acepta una firma válida", async () => {
    expect(await verifyPaddleSignature(body, sign(ts), secret, now)).toBe(true);
  });
  it("rechaza un cuerpo alterado", async () => {
    expect(await verifyPaddleSignature(body + " ", sign(ts), secret, now)).toBe(false);
  });
  it("rechaza una firma vieja", async () => {
    expect(await verifyPaddleSignature(body, sign(ts - 3600), secret, now)).toBe(false);
  });
  it("rechaza cabecera ausente o secreto equivocado", async () => {
    expect(await verifyPaddleSignature(body, null, secret, now)).toBe(false);
    expect(await verifyPaddleSignature(body, sign(ts), "otro", now)).toBe(false);
  });
});

describe("mapPaddleSubscription", () => {
  it("la prueba cuenta como activa y guarda el fin de la prueba", () => {
    const r = mapPaddleSubscription({
      id: "sub_1", status: "trialing", next_billed_at: "2026-12-25T00:00:00Z",
      items: [{ trial_dates: { ends_at: "2026-12-25T00:00:00Z" } }],
    });
    expect(r).toEqual({ status: "active", current_period_end: "2026-12-25T00:00:00Z", trial_ends_at: "2026-12-25T00:00:00Z" });
  });
  it("una cancelación programada conserva el acceso hasta la fecha", () => {
    const r = mapPaddleSubscription({
      id: "sub_1", status: "active",
      scheduled_change: { action: "cancel", effective_at: "2027-01-10T00:00:00Z" },
    });
    expect(r).toEqual({ status: "cancelled", current_period_end: "2027-01-10T00:00:00Z" });
  });
  it("past_due y canceled", () => {
    expect(mapPaddleSubscription({ id: "s", status: "past_due", next_billed_at: "2027-01-01T00:00:00Z" }).status).toBe("past_due");
    expect(mapPaddleSubscription({ id: "s", status: "canceled", canceled_at: "2027-01-02T00:00:00Z" }))
      .toEqual({ status: "cancelled", current_period_end: "2027-01-02T00:00:00Z" });
  });
});

describe("checkout de Facturación", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("copia el precio del plan sin la prueba y guarda dueño, negocio y plan", async () => {
    const fetchMock = stubPaddle({
      "GET /prices/pri_pro": {
        id: "pri_pro", product_id: "pro_agendalo", name: "Agendalo Pro - 180 USD/mes",
        description: "Plan Pro", unit_price: { amount: "18000", currency_code: "USD" },
        billing_cycle: { interval: "month", frequency: 1 },
        trial_period: { interval: "day", frequency: 14 }, tax_mode: "external",
      },
      "POST /transactions": { id: "txn_1" },
    });
    expect(await createPaddleCheckoutTransaction("pro", { ownerId: "u1", businessId: "b1" })).toEqual({ id: "txn_1" });
    const body = bodyOf(fetchMock, 1);
    expect(body.items).toEqual([{
      quantity: 1,
      price: {
        product_id: "pro_agendalo", name: "Agendalo Pro - 180 USD/mes", description: "Plan Pro",
        unit_price: { amount: "18000", currency_code: "USD" },
        billing_cycle: { interval: "month", frequency: 1 }, tax_mode: "external",
      },
    }]);
    expect(body.items[0].price).not.toHaveProperty("trial_period");
    expect(body.custom_data).toEqual({ owner_id: "u1", business_id: "b1", plan: "pro" });
  });

  it("solo confirma transacciones pagadas de este dueño, negocio y plan", async () => {
    const txn = (over: object) => ({
      "GET /transactions/txn_1": {
        id: "txn_1", status: "completed", subscription_id: "sub_1",
        custom_data: { owner_id: "u1", business_id: "b1", plan: "pro" }, ...over,
      },
      "GET /subscriptions/sub_1": { id: "sub_1", status: "active", custom_data: { owner_id: "u1" } },
    });
    const expected = { ownerId: "u1", businessId: "b1", plan: "pro" as const };

    stubPaddle(txn({}));
    expect((await confirmPaddleTransaction("txn_1", expected)).state).toBe("paid");
    stubPaddle(txn({ status: "ready", subscription_id: null }));
    expect((await confirmPaddleTransaction("txn_1", expected)).state).toBe("pending");
    stubPaddle(txn({ status: "paid", subscription_id: null }));
    expect((await confirmPaddleTransaction("txn_1", expected)).state).toBe("pending");
    stubPaddle(txn({ status: "canceled" }));
    expect((await confirmPaddleTransaction("txn_1", expected)).state).toBe("failed");
    stubPaddle(txn({ custom_data: { owner_id: "otro", business_id: "b1", plan: "pro" } }));
    expect((await confirmPaddleTransaction("txn_1", expected)).state).toBe("failed");
    stubPaddle(txn({ custom_data: { owner_id: "u1", business_id: "b2", plan: "pro" } }));
    expect((await confirmPaddleTransaction("txn_1", expected)).state).toBe("failed");
    stubPaddle(txn({ custom_data: { owner_id: "u1", business_id: "b1", plan: "basic" } }));
    expect((await confirmPaddleTransaction("txn_1", expected)).state).toBe("failed");
  });
});

describe("cambio de plan en Paddle", () => {
  afterEach(() => vi.unstubAllGlobals());
  const base = { id: "sub_1", custom_data: { owner_id: "u1", plan: "basic" } };
  const basic = { ...base, status: "active" as const, items: [{ price: { id: "pri_basic" } }] };

  it("reconoce el plan por el precio de catálogo o por custom_data", () => {
    expect(paddlePlanOf(basic)).toBe("basic");
    expect(paddlePlanOf({ ...basic, items: [{ price: { id: "pri_pro" } }] })).toBe("pro");
    expect(paddlePlanOf({ ...basic, items: [{ price: { id: "pri_copia" } }], custom_data: { plan: "pro" } })).toBe("pro");
    expect(paddlePlanOf({ id: "s", status: "active" })).toBeNull();
  });

  it("clasifica el cambio", () => {
    expect(paddlePlanChangeKind(basic, "basic")).toBeNull();
    expect(paddlePlanChangeKind(basic, "pro")).toBe("change");
    expect(paddlePlanChangeKind({ ...basic, status: "trialing" }, "pro")).toBe("trial_change");
    const cancelling = { ...basic, scheduled_change: { action: "cancel", effective_at: "2027-01-10T00:00:00Z" } };
    expect(paddlePlanChangeKind(cancelling, "basic")).toBe("reactivate");
    expect(paddlePlanChangeKind(cancelling, "pro")).toBe("change");
  });

  it("con el plan pagado prorratea y cobra en el momento", async () => {
    const fetchMock = stubPaddle({ "PATCH /subscriptions/sub_1": { ...basic, items: [{ price: { id: "pri_pro" } }] } });
    await changePaddlePlan(basic, "pro");
    expect(bodyOf(fetchMock)).toEqual({
      items: [{ price_id: "pri_pro", quantity: 1 }],
      proration_billing_mode: "prorated_immediately",
      custom_data: { owner_id: "u1", plan: "pro" },
    });
  });

  it("en prueba no cobra (Paddle solo acepta do_not_bill)", async () => {
    const fetchMock = stubPaddle({ "PATCH /subscriptions/sub_1": basic });
    await changePaddlePlan({ ...basic, status: "trialing" }, "pro");
    expect(bodyOf(fetchMock).proration_billing_mode).toBe("do_not_bill");
  });

  it("reactivar solo quita la baja programada", async () => {
    const fetchMock = stubPaddle({ "PATCH /subscriptions/sub_1": basic });
    await changePaddlePlan({ ...basic, scheduled_change: { action: "cancel", effective_at: "x" } }, "basic");
    expect(bodyOf(fetchMock)).toEqual({ scheduled_change: null });
  });

  it("la vista previa devuelve lo que Paddle cobraría hoy", async () => {
    const fetchMock = stubPaddle({
      "PATCH /subscriptions/sub_1/preview": {
        update_summary: { result: { action: "charge", amount: "4500", currency_code: "USD" } },
      },
    });
    expect(await previewPaddlePlanChange(basic, "pro")).toEqual({ action: "charge", amount: "4500", currency: "USD" });
    expect(bodyOf(fetchMock).proration_billing_mode).toBe("prorated_immediately");
  });

  it("sin cambio de precio no hay vista previa", async () => {
    const fetchMock = stubPaddle({});
    const cancelling = { ...basic, scheduled_change: { action: "cancel", effective_at: "x" } };
    expect(await previewPaddlePlanChange(cancelling, "basic")).toEqual({ action: "none", amount: null, currency: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
