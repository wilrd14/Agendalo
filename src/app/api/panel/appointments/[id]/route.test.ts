// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { mockGetUser, state, mockSendEmail } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockSendEmail: vi.fn(),
  state: {
    business: null as any,
    owned: null as any,
    appointment: null as any,
    updates: [] as { table: string; patch: any; filters: [string, unknown][] }[],
    inserts: [] as { table: string; payload: any }[],
  },
}));

/** Query builder falso: registra update/insert con sus filtros. */
function makeQuery(table: string, admin: boolean) {
  const filters: [string, unknown][] = [];
  let mode: "select" | "update" = "select";
  let patch: any = null;
  const q: any = {};
  q.select = vi.fn(() => q);
  q.eq = vi.fn((col: string, val: unknown) => {
    filters.push([col, val]);
    return q;
  });
  q.update = vi.fn((p: any) => {
    mode = "update";
    patch = p;
    return q;
  });
  q.maybeSingle = vi.fn(async () => {
    if (table === "businesses") return { data: state.business, error: null };
    if (table === "appointments") return { data: admin ? state.appointment : state.owned, error: null };
    return { data: null, error: null };
  });
  q.insert = vi.fn((payload: any) => {
    state.inserts.push({ table, payload });
    return { select: () => ({ single: async () => ({ data: { id: "pay-1", ...payload }, error: null }) }) };
  });
  q.then = (resolve: any) => {
    if (mode === "update") state.updates.push({ table, patch, filters });
    return resolve({ data: null, error: null });
  };
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mockGetUser },
    from: (t: string) => makeQuery(t, false),
  }),
  createServiceClient: () => ({ from: (t: string) => makeQuery(t, true) }),
}));

vi.mock("@/lib/resend/send-email", () => ({ sendEmail: mockSendEmail }));

import { POST } from "./route";

function appointment(overrides: Record<string, any> = {}) {
  return {
    id: "a1",
    business_id: "biz-1",
    date: "2099-01-05",
    start_time: "09:00:00",
    end_time: "10:00:00",
    status: "pending",
    deposit_amount: null,
    deposit_status: null,
    cancel_token: "tok",
    services: { name: "Corte", price: 1000, currency: "DOP" },
    client_contact_name: "Ana Pérez",
    client_contact_email: "ana@example.com",
    payments: [],
    ...overrides,
  };
}

function call(body: Record<string, unknown>) {
  const req = new NextRequest("http://localhost/api/panel/appointments/a1", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return POST(req, { params: Promise.resolve({ id: "a1" }) });
}

beforeEach(() => {
  mockGetUser.mockResolvedValue({ data: { user: { id: "owner-1" } } });
  mockSendEmail.mockReset();
  mockSendEmail.mockResolvedValue({ ok: true, data: { id: "mail-1" } });
  state.business = { id: "biz-1", name: "Salón Rosa", phone: "809-555-0000", slug: "salon-rosa", timezone: "America/Santo_Domingo" };
  state.owned = { id: "a1" };
  state.appointment = appointment();
  state.updates = [];
  state.inserts = [];
});

describe("POST /api/panel/appointments/[id] - permisos", () => {
  it("401 sin sesión", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });
    expect((await call({ action: "confirm" })).status).toBe(401);
  });

  it("404 si la cita no es del negocio del dueño y no escribe nada", async () => {
    state.owned = null;
    const res = await call({ action: "cancel" });
    expect(res.status).toBe(404);
    expect(state.updates).toHaveLength(0);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("400 con una acción desconocida", async () => {
    expect((await call({ action: "borrar" })).status).toBe(400);
  });
});

describe("confirmar y cancelar", () => {
  it("confirmar cambia el estado y envía el correo de cita confirmada", async () => {
    const res = await call({ action: "confirm" });
    expect(res.status).toBe(200);
    expect(state.updates[0]).toMatchObject({ table: "appointments", patch: { status: "confirmed" } });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const mail = mockSendEmail.mock.calls[0][0];
    expect(mail.to).toBe("ana@example.com");
    expect(mail.subject).toMatch(/confirmada/i);
    expect(mail.html).toContain("/cancelar/tok");
  });

  it("cancelar guarda el motivo y envía el correo de cancelación", async () => {
    state.appointment = appointment({ status: "confirmed" });
    const res = await call({ action: "cancel", reason: "Se fue la luz <b>" });
    expect(res.status).toBe(200);
    expect(state.updates[0].patch).toEqual({ status: "cancelled", cancellation_reason: "Se fue la luz <b>" });
    const mail = mockSendEmail.mock.calls[0][0];
    expect(mail.subject).toMatch(/cancelada/i);
    expect(mail.html).toContain("Se fue la luz &lt;b&gt;");
    expect(mail.html).toContain("/salon-rosa");
  });

  it.each(["confirm", "cancel"] as const)("does not contact a global profile for a legacy booking (%s)", async (action) => {
    state.appointment = appointment({
      client_contact_email: null,
      client_contact_name: null,
      users: { full_name: "Perfil global", email: "global@example.com" },
    });
    const response = await call({ action });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ emailSent: false });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("no cancela una cita completada", async () => {
    state.appointment = appointment({ status: "completed" });
    expect((await call({ action: "cancel" })).status).toBe(409);
    expect(state.updates).toHaveLength(0);
  });
});

describe("completar y reactivar", () => {
  it("no completa una cita futura", async () => {
    state.appointment = appointment({ status: "confirmed" });
    expect((await call({ action: "complete" })).status).toBe(409);
  });

  it("completa una cita confirmada que ya pasó", async () => {
    state.appointment = appointment({ status: "confirmed", date: "2020-01-05" });
    expect((await call({ action: "complete" })).status).toBe(200);
    expect(state.updates[0].patch).toEqual({ status: "completed" });
  });

  it("no reactiva una cancelada con depósito reembolsado", async () => {
    state.appointment = appointment({ status: "cancelled", deposit_status: "refunded", deposit_amount: 200 });
    expect((await call({ action: "reactivate" })).status).toBe(409);
  });
});

describe("reembolso de depósito", () => {
  it("marca como reembolsado el pago de depósito y la cita", async () => {
    state.appointment = appointment({ status: "cancelled", deposit_status: "paid", deposit_amount: 200 });
    const res = await call({ action: "refund-deposit" });
    expect(res.status).toBe(200);
    const [payment, appt] = state.updates;
    expect(payment.table).toBe("payments");
    expect(payment.patch).toEqual({ status: "refunded" });
    expect(payment.filters).toEqual(
      expect.arrayContaining([
        ["appointment_id", "a1"],
        ["is_deposit", true],
        ["status", "completed"],
      ])
    );
    expect(appt).toMatchObject({ table: "appointments", patch: { deposit_status: "refunded" } });
  });
});

describe("registrar pago", () => {
  it("inserta el pago en efectivo en la moneda del servicio", async () => {
    state.appointment = appointment({ status: "completed", date: "2020-01-05" });
    const res = await call({ action: "register-payment", amount: 600, method: "cash" });
    expect(res.status).toBe(200);
    expect(state.inserts[0]).toEqual({
      table: "payments",
      payload: {
        business_id: "biz-1",
        appointment_id: "a1",
        amount: 600,
        currency: "DOP",
        method: "cash",
        status: "completed",
        is_deposit: false,
      },
    });
  });

  it("rechaza un monto mayor que el saldo pendiente", async () => {
    state.appointment = appointment({
      status: "completed",
      payments: [{ amount: 700, currency: "DOP", status: "completed", is_deposit: false }],
    });
    expect((await call({ action: "register-payment", amount: 400, method: "transfer" })).status).toBe(400);
    expect(state.inserts).toHaveLength(0);
  });

  it("no registra nada si la cita ya está pagada (p. ej. por PayPal)", async () => {
    state.appointment = appointment({
      status: "completed",
      payments: [{ amount: 16.66, currency: "USD", status: "completed", is_deposit: false }],
    });
    expect((await call({ action: "register-payment", amount: 1, method: "transfer" })).status).toBe(409);
    expect(state.inserts).toHaveLength(0);
  });
});

describe("comprobante de transferencia", () => {
  it("aceptar confirma la cita, marca el comprobante, registra el pago y avisa por correo", async () => {
    state.appointment = appointment({ transfer_receipt_status: "submitted" });
    const res = await call({ action: "accept-receipt", amount: 1000 });
    expect(res.status).toBe(200);
    expect(state.updates[0].patch).toEqual({
      status: "confirmed",
      transfer_receipt_status: "accepted",
      transfer_receipt_note: null,
    });
    expect(state.inserts[0]).toMatchObject({
      table: "payments",
      payload: { amount: 1000, currency: "DOP", method: "transfer", status: "completed", is_deposit: false },
    });
    expect(mockSendEmail.mock.calls[0][0].subject).toMatch(/confirmada/i);
  });

  it("aceptar sin monto confirma la cita sin registrar pago", async () => {
    state.appointment = appointment({ transfer_receipt_status: "submitted" });
    expect((await call({ action: "accept-receipt" })).status).toBe(200);
    expect(state.inserts).toHaveLength(0);
  });

  it("no acepta un monto mayor que el saldo pendiente y no cambia nada", async () => {
    state.appointment = appointment({ transfer_receipt_status: "submitted" });
    expect((await call({ action: "accept-receipt", amount: 5000 })).status).toBe(400);
    expect(state.updates).toHaveLength(0);
    expect(state.inserts).toHaveLength(0);
  });

  it("409 si no hay comprobante por revisar", async () => {
    expect((await call({ action: "accept-receipt" })).status).toBe(409);
    state.appointment = appointment({ transfer_receipt_status: "accepted", status: "confirmed" });
    expect((await call({ action: "reject-receipt" })).status).toBe(409);
    expect(state.updates).toHaveLength(0);
  });

  it("rechazar deja la cita pendiente, guarda el motivo y envía el enlace para subir otro", async () => {
    state.appointment = appointment({ transfer_receipt_status: "submitted" });
    const res = await call({ action: "reject-receipt", reason: "No se ve el monto" });
    expect(res.status).toBe(200);
    expect(state.updates[0].patch).toEqual({
      transfer_receipt_status: "rejected",
      transfer_receipt_note: "No se ve el monto",
    });
    const mail = mockSendEmail.mock.calls[0][0];
    expect(mail.subject).toMatch(/comprobante/i);
    expect(mail.html).toContain("No se ve el monto");
    expect(mail.html).toContain("/cancelar/tok");
  });
});
