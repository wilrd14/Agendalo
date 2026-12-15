// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { state, mockUpload, mockRemove, mockRateLimited } = vi.hoisted(() => ({
  state: {
    appointment: null as any,
    transfer: null as any,
    updateError: null as any,
    updates: [] as { patch: any; filters: [string, unknown][] }[],
  },
  mockUpload: vi.fn(),
  mockRemove: vi.fn(),
  mockRateLimited: vi.fn(),
}));

function makeQuery(table: string) {
  const filters: [string, unknown][] = [];
  let patch: any = null;
  const q: any = {};
  q.select = vi.fn(() => q);
  q.eq = vi.fn((col: string, val: unknown) => {
    filters.push([col, val]);
    return q;
  });
  q.update = vi.fn((p: any) => {
    patch = p;
    return q;
  });
  q.maybeSingle = vi.fn(async () => ({
    data: table === "appointments" ? state.appointment : state.transfer,
    error: null,
  }));
  q.then = (resolve: any) => {
    state.updates.push({ patch, filters });
    return resolve({ data: null, error: state.updateError });
  };
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: (t: string) => makeQuery(t),
    storage: { from: () => ({ upload: mockUpload, remove: mockRemove }) },
  }),
}));

vi.mock("@/lib/rate-limit", () => ({
  getClientIp: () => "1.2.3.4",
  isRateLimited: mockRateLimited,
}));

import { POST } from "./route";

const TOKEN = "tok-0123456789abcdef";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PDF = new TextEncoder().encode("%PDF-1.7\nhola");

function call(file: Blob | null, opts: { name?: string; token?: string } = {}) {
  const form = new FormData();
  form.append("token", opts.token ?? TOKEN);
  if (file) form.append("file", file, opts.name ?? "comprobante");
  const req = new NextRequest("http://localhost/api/appointments/receipt", {
    method: "POST",
    body: form,
  });
  return POST(req);
}

beforeEach(() => {
  state.appointment = {
    id: "appt-1",
    business_id: "biz-1",
    status: "pending",
    transfer_receipt_status: null,
    transfer_receipt_path: null,
  };
  state.transfer = { id: "pm-1" };
  state.updateError = null;
  state.updates = [];
  mockUpload.mockReset();
  mockUpload.mockResolvedValue({ data: { path: "x" }, error: null });
  mockRemove.mockReset();
  mockRemove.mockResolvedValue({ data: [], error: null });
  mockRateLimited.mockReset();
  mockRateLimited.mockResolvedValue(false);
});

describe("POST /api/appointments/receipt", () => {
  it("sube el comprobante al bucket privado bajo el negocio y la cita, y lo marca por revisar", async () => {
    const res = await call(new Blob([PNG], { type: "image/png" }));
    expect(res.status).toBe(201);
    const [path, , options] = mockUpload.mock.calls[0];
    expect(path).toMatch(/^biz-1\/appt-1\/[0-9a-f-]+\.png$/);
    expect(options).toMatchObject({ contentType: "image/png", upsert: false });
    expect(state.updates[0].patch).toMatchObject({
      transfer_receipt_path: path,
      transfer_receipt_status: "submitted",
      transfer_receipt_note: null,
    });
    expect(state.updates[0].filters).toContainEqual(["status", "pending"]);
  });

  it("acepta PDF y borra el comprobante anterior al reemplazarlo", async () => {
    state.appointment.transfer_receipt_status = "rejected";
    state.appointment.transfer_receipt_path = "biz-1/appt-1/viejo.jpg";
    const res = await call(new Blob([PDF], { type: "application/pdf" }));
    expect(res.status).toBe(201);
    expect(mockUpload.mock.calls[0][0]).toMatch(/\.pdf$/);
    expect(mockRemove).toHaveBeenCalledWith(["biz-1/appt-1/viejo.jpg"]);
  });

  it("rechaza tipos no permitidos y archivos cuyo contenido no coincide", async () => {
    expect((await call(new Blob(["<svg/>"], { type: "image/svg+xml" }))).status).toBe(400);
    expect((await call(new Blob([PDF], { type: "image/png" }))).status).toBe(400);
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("rechaza archivos de más de 5 MB sin subir nada", async () => {
    const big = new Uint8Array(5 * 1024 * 1024 + 10);
    big.set(PNG);
    const res = await call(new Blob([big], { type: "image/png" }));
    expect([400, 413]).toContain(res.status);
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("404 con un token que no es de ninguna cita", async () => {
    state.appointment = null;
    expect((await call(new Blob([PNG], { type: "image/png" }))).status).toBe(404);
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("409 si la cita ya no está pendiente o el comprobante ya fue aceptado", async () => {
    state.appointment.status = "confirmed";
    expect((await call(new Blob([PNG], { type: "image/png" }))).status).toBe(409);
    state.appointment.status = "pending";
    state.appointment.transfer_receipt_status = "accepted";
    state.appointment.transfer_receipt_path = "biz-1/appt-1/a.png";
    expect((await call(new Blob([PNG], { type: "image/png" }))).status).toBe(409);
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("409 si el negocio no cobra por transferencia", async () => {
    state.transfer = null;
    expect((await call(new Blob([PNG], { type: "image/png" }))).status).toBe(409);
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("429 cuando se pasa del límite de intentos", async () => {
    mockRateLimited.mockResolvedValue(true);
    expect((await call(new Blob([PNG], { type: "image/png" }))).status).toBe(429);
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("si no se puede guardar la cita, borra el archivo recién subido", async () => {
    state.updateError = { code: "XX000" };
    const res = await call(new Blob([PNG], { type: "image/png" }));
    expect(res.status).toBe(500);
    expect(mockRemove).toHaveBeenCalledWith([mockUpload.mock.calls[0][0]]);
  });
});
