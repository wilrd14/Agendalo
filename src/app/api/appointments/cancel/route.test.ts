// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const { state, mockSendCancellation, mockRateLimited } = vi.hoisted(() => ({
  state: {
    appointment: null as any,
    updated: { id: "appt-1" } as any,
    updatePayload: null as any,
    updateFilters: [] as any[],
  },
  mockSendCancellation: vi.fn(async () => true),
  mockRateLimited: vi.fn(async () => false),
}));

function makeQuery() {
  const q: any = {};
  let mode: "read" | "update" = "read";
  q.select = vi.fn(() => q);
  q.eq = vi.fn((col: string, val: unknown) => {
    if (mode === "update") state.updateFilters.push(["eq", col, val]);
    return q;
  });
  q.in = vi.fn((col: string, val: unknown) => {
    if (mode === "update") state.updateFilters.push(["in", col, val]);
    return q;
  });
  q.update = vi.fn((payload: any) => {
    mode = "update";
    state.updatePayload = payload;
    return q;
  });
  q.maybeSingle = vi.fn(async () =>
    mode === "update"
      ? { data: state.updated, error: null }
      : { data: state.appointment, error: null }
  );
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ from: () => makeQuery() }),
}));

vi.mock("@/lib/rate-limit", () => ({
  getClientIp: () => "1.2.3.4",
  isRateLimited: mockRateLimited,
}));

vi.mock("@/lib/appointment-emails", () => ({
  sendCancellationEmail: mockSendCancellation,
}));

import { POST } from "./route";

const TOKEN = "0f7c3a52-7d1b-4b8e-9b1e-1234567890ab";

function request(body: Record<string, unknown>) {
  return new NextRequest("http://localhost/api/appointments/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  // 9 nov 2026, 10:00 en Santo Domingo (UTC-4).
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-09T14:00:00Z"));
  state.appointment = {
    id: "appt-1",
    status: "confirmed",
    date: "2026-11-11",
    start_time: "10:00:00",
    businesses: { timezone: "America/Santo_Domingo" },
  };
  state.updated = { id: "appt-1" };
  state.updatePayload = null;
  state.updateFilters = [];
  mockSendCancellation.mockClear();
  mockRateLimited.mockResolvedValue(false);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("POST /api/appointments/cancel", () => {
  it("cancela, guarda el motivo y envía el correo", async () => {
    const res = await POST(request({ token: TOKEN, reason: "Me surgió algo" }));
    expect(res.status).toBe(200);
    expect(state.updatePayload).toEqual({
      status: "cancelled",
      cancellation_reason: "Me surgió algo",
    });
    expect(state.updateFilters).toContainEqual(["in", "status", ["pending", "confirmed"]]);
    expect(mockSendCancellation).toHaveBeenCalledWith(expect.anything(), "appt-1", "Me surgió algo");
  });

  it("rechaza si faltan menos de 24 h en la zona del negocio", async () => {
    state.appointment.date = "2026-11-10";
    state.appointment.start_time = "09:00:00";
    const res = await POST(request({ token: TOKEN }));
    expect(res.status).toBe(409);
    expect((await res.json()).state).toBe("too_late");
    expect(state.updatePayload).toBeNull();
  });

  it("rechaza si ya está cancelada o ya pasó", async () => {
    state.appointment.status = "cancelled";
    let res = await POST(request({ token: TOKEN }));
    expect((await res.json()).state).toBe("cancelled");

    state.appointment.status = "pending";
    state.appointment.date = "2026-11-01";
    res = await POST(request({ token: TOKEN }));
    expect((await res.json()).state).toBe("past");
    expect(mockSendCancellation).not.toHaveBeenCalled();
  });

  it("404 si el token no existe", async () => {
    state.appointment = null;
    const res = await POST(request({ token: TOKEN }));
    expect(res.status).toBe(404);
  });

  it("400 con token inválido y 429 con rate limit", async () => {
    expect((await POST(request({ token: "x" }))).status).toBe(400);
    mockRateLimited.mockResolvedValueOnce(true);
    expect((await POST(request({ token: TOKEN }))).status).toBe(429);
  });

  it("500 sin detalles si la cita cambió entre lectura y escritura", async () => {
    state.updated = null;
    const res = await POST(request({ token: TOKEN }));
    expect(res.status).toBe(500);
    expect(mockSendCancellation).not.toHaveBeenCalled();
  });
});
