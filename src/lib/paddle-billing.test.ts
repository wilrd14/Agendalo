// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const p = vi.hoisted(() => ({
  confirm: vi.fn(), getSub: vi.fn(), createCheckout: vi.fn(), cancelTxn: vi.fn(),
  change: vi.fn(), preview: vi.fn(), cancelSub: vi.fn(),
}));
vi.mock("@/lib/paddle", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/paddle")>();
  return {
    ...real,
    confirmPaddleTransaction: p.confirm,
    getPaddleSubscription: p.getSub,
    createPaddleCheckoutTransaction: p.createCheckout,
    cancelPaddleTransaction: p.cancelTxn,
    changePaddlePlan: p.change,
    previewPaddlePlanChange: p.preview,
    cancelPaddleSubscription: p.cancelSub,
  };
});
vi.mock("@/lib/paypal", () => ({ cancelPaypalSubscription: vi.fn(), getPaypalSubscription: vi.fn() }));

import { finalizePaddleCheckout, startPaddleBilling } from "./paddle-billing";

type Op = { table: string; op: string; values?: unknown; filters: unknown[][] };

/** Supabase falso: `select` devuelve `rows[table]`; registra inserts y updates. */
function fakeDb(rows: Record<string, unknown[]> = {}) {
  const ops: Op[] = [];
  const client: any = {
    from(table: string) {
      const rec: Op = { table, op: "select", filters: [] };
      const q: any = {};
      for (const m of ["select", "eq", "in", "neq", "not", "is", "order", "limit"]) {
        q[m] = (...args: unknown[]) => { if (m !== "select") rec.filters.push([m, ...args]); return q; };
      }
      q.update = (values: unknown) => { rec.op = "update"; rec.values = values; ops.push(rec); return q; };
      q.insert = (values: unknown) => { rec.op = "insert"; rec.values = values; ops.push(rec); return q; };
      q.single = async () => ({ data: { id: "new-row" }, error: null });
      q.then = (resolve: (v: unknown) => void) =>
        resolve(rec.op === "select" ? { data: rows[table] ?? [], error: null } : { error: null });
      return q;
    },
  };
  return { client, ops };
}

const ids = { ownerId: "u1", businessId: "b1" };
const start = (db: ReturnType<typeof fakeDb>, over: object = {}) =>
  startPaddleBilling(db.client, { ...ids, email: "dueña@example.com", plan: "pro", confirm: false, ...over });

beforeEach(() => {
  vi.resetAllMocks();
  p.cancelTxn.mockResolvedValue(true);
  p.createCheckout.mockResolvedValue({ id: "txn_new" });
});

describe("finalizePaddleCheckout", () => {
  const row = { id: "r1", plan: "pro", status: "approval_pending", paddle_transaction_id: "txn_1" };

  it("activa la fila con la suscripción que confirmó Paddle", async () => {
    p.confirm.mockResolvedValue({ state: "paid", subscription: {
      id: "sub_1", status: "active", next_billed_at: "2027-01-15T00:00:00Z", custom_data: { plan: "pro" },
    } });
    const db = fakeDb();
    expect(await finalizePaddleCheckout(db.client, row, ids)).toBe("active");
    expect(p.confirm).toHaveBeenCalledWith("txn_1", { ownerId: "u1", businessId: "b1", plan: "pro" });
    expect(db.ops[0]).toMatchObject({ op: "update", values: {
      status: "active", plan: "pro", current_period_end: "2027-01-15T00:00:00Z",
      paddle_subscription_id: "sub_1", requires_server_activation: false,
    }, filters: [["eq", "id", "r1"]] });
  });

  it("si Paddle no ha cobrado no toca nada; si no es de este negocio, caduca", async () => {
    p.confirm.mockResolvedValueOnce({ state: "pending" });
    const db = fakeDb();
    expect(await finalizePaddleCheckout(db.client, row, ids)).toBe("pending");
    expect(db.ops).toHaveLength(0);
    p.confirm.mockResolvedValueOnce({ state: "failed" });
    expect(await finalizePaddleCheckout(db.client, row, ids)).toBe("failed");
    expect(db.ops[0]).toMatchObject({ op: "update", values: { status: "expired" } });
  });
});

describe("startPaddleBilling", () => {
  const paddleRow = {
    id: "cur", plan: "basic", status: "active", paypal_subscription_id: null,
    paddle_subscription_id: "sub_1", current_period_end: "2027-01-15T00:00:00Z", created_at: "2026-12-01T00:00:00Z",
  };
  const paddleSub = { id: "sub_1", status: "active", items: [{ price: { id: "pri_x" } }], custom_data: { owner_id: "u1", plan: "basic" } };

  it("sin plan abre un checkout de Paddle y guarda la transacción", async () => {
    const db = fakeDb({ subscriptions: [] });
    const res = await start(db);
    expect(res).toEqual({ status: 200, body: { transactionId: "txn_new", subscriptionId: "new-row", email: "dueña@example.com" } });
    expect(p.createCheckout).toHaveBeenCalledWith("pro", ids);
    expect(db.ops.find((o) => o.op === "insert")?.values).toMatchObject({
      business_id: "b1", plan: "pro", status: "approval_pending",
      requires_server_activation: true, paddle_transaction_id: "txn_new",
    });
  });

  it("con plan de PayPal también va a checkout (sin cambiar PayPal todavía)", async () => {
    const db = fakeDb({ subscriptions: [{ ...paddleRow, paddle_subscription_id: null, paypal_subscription_id: "I-1" }] });
    expect((await start(db)).body).toHaveProperty("transactionId", "txn_new");
    expect(p.getSub).not.toHaveBeenCalled();
  });

  it("no cobra dos veces el mismo plan de PayPal", async () => {
    const db = fakeDb({ subscriptions: [{ ...paddleRow, plan: "pro", paddle_subscription_id: null, paypal_subscription_id: "I-1" }] });
    expect((await start(db)).status).toBe(400);
    expect(p.createCheckout).not.toHaveBeenCalled();
  });

  it("con Paddle vigente primero muestra el cobro y solo cambia al confirmar", async () => {
    p.getSub.mockResolvedValue(paddleSub);
    p.preview.mockResolvedValue({ action: "charge", amount: "4500", currency: "USD" });
    const db = fakeDb({ subscriptions: [paddleRow] });
    const first = await start(db);
    expect(first.body).toEqual({ confirm: {
      kind: "change", plan: "pro", from: "basic",
      preview: { action: "charge", amount: "4500", currency: "USD" }, nextBilledAt: null,
    } });
    expect(p.change).not.toHaveBeenCalled();
    expect(p.createCheckout).not.toHaveBeenCalled();

    p.change.mockResolvedValue({ ...paddleSub, custom_data: { owner_id: "u1", plan: "pro" } });
    const second = await start(db, { confirm: true });
    expect(second).toEqual({ status: 200, body: { changed: true, kind: "change", plan: "pro" } });
    expect(db.ops.find((o) => o.op === "update")?.values).toMatchObject({ plan: "pro", status: "active" });
  });

  it("no cambia una suscripción con cobro pendiente", async () => {
    p.getSub.mockResolvedValue({ ...paddleSub, status: "past_due" });
    expect((await start(fakeDb({ subscriptions: [paddleRow] }), { confirm: true })).status).toBe(409);
    expect(p.change).not.toHaveBeenCalled();
  });

  it("una suscripción de Paddle ya terminada se contrata de nuevo con checkout", async () => {
    p.getSub.mockResolvedValue({ ...paddleSub, status: "canceled", canceled_at: "2026-12-10T00:00:00Z" });
    const db = fakeDb({ subscriptions: [{ ...paddleRow, status: "cancelled", current_period_end: "2099-01-01T00:00:00Z" }] });
    expect((await start(db)).body).toHaveProperty("transactionId", "txn_new");
  });

  it("si un checkout anterior ya se pagó, lo activa y no abre otro", async () => {
    const db = fakeDb({ subscriptions: [
      { id: "old", plan: "pro", status: "approval_pending", paddle_transaction_id: "txn_old", created_at: new Date().toISOString() },
    ] });
    p.confirm.mockResolvedValue({ state: "paid", subscription: { id: "sub_9", status: "active", custom_data: { plan: "pro" } } });
    const res = await start(db);
    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty("refresh", true);
    expect(p.createCheckout).not.toHaveBeenCalled();
  });

  it("anula en Paddle el checkout anterior sin pagar antes de abrir otro", async () => {
    const db = fakeDb({ subscriptions: [
      { id: "old", plan: "basic", status: "approval_pending", paddle_transaction_id: "txn_old", created_at: new Date().toISOString() },
    ] });
    p.confirm.mockResolvedValue({ state: "pending" });
    expect((await start(db)).body).toHaveProperty("transactionId", "txn_new");
    expect(p.cancelTxn).toHaveBeenCalledWith("txn_old");
  });

  it("una prueba de PayPal en curso bloquea el cambio", async () => {
    const db = fakeDb({ subscriptions: [{
      ...paddleRow, paddle_subscription_id: null, paypal_subscription_id: "I-T", signup_trial: true,
      trial_ends_at: new Date(Date.now() + 86400000).toISOString(),
    }] });
    expect((await start(db)).status).toBe(409);
  });
});
