// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const { mockCreateUser, mockGetUser, mockSendBookingEmail, tables, inserted, updates } =
  vi.hoisted(() => ({
    mockCreateUser: vi.fn(),
    mockGetUser: vi.fn(),
    mockSendBookingEmail: vi.fn(async () => true),
    tables: { current: {} as Record<string, any> },
    inserted: { current: null as any },
    updates: { current: [] as { table: string; payload: any; or?: string }[] },
  }));

/**
 * Query builder falso: todos los filtros encadenan; los terminales devuelven
 * lo configurado en `tables.current[tabla]`.
 */
function makeQuery(table: string) {
  const cfg = tables.current[table] ?? {};
  const q: any = {};
  for (const m of ["select", "eq", "neq", "in", "lt", "gt", "order"]) {
    q[m] = vi.fn(() => q);
  }
  q.maybeSingle = vi.fn(async () => ({ data: cfg.row ?? null, error: null }));
  // .limit(): solapes (appointments), empleados reservables (employees) o
  // historial de suscripciones (subscriptions).
  q.limit = vi.fn(async () => ({ data: cfg.overlapping ?? cfg.list ?? [], error: null }));
  // `availability` y las citas del día terminan sin terminal: thenable.
  q.then = (resolve: any) => resolve({ data: cfg.rows ?? [], error: null });
  q.update = vi.fn((payload: any) => {
    const entry: { table: string; payload: any; or?: string } = { table, payload };
    updates.current.push(entry);
    q.or = vi.fn((filter: string) => {
      entry.or = filter;
      return q;
    });
    return q;
  });
  q.insert = vi.fn((payload: any) => {
    inserted.current = payload;
    return {
      select: () => ({
        single: async () =>
          cfg.insertError
            ? { data: null, error: cfg.insertError }
            : { data: { id: "appt-1", cancel_token: payload.cancel_token }, error: null },
      }),
    };
  });
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: (table: string) => makeQuery(table),
    auth: { admin: { createUser: mockCreateUser } },
  }),
  createClient: async () => ({ auth: { getUser: mockGetUser } }),
}));

vi.mock("@/lib/rate-limit", () => ({
  getClientIp: () => "1.2.3.4",
  isRateLimited: vi.fn(async () => false),
}));

vi.mock("@/lib/appointment-emails", () => ({
  sendBookingEmail: mockSendBookingEmail,
}));

import { POST } from "./route";

const BIZ = "11111111-1111-4111-8111-111111111111";
const SVC = "22222222-2222-4222-8222-222222222222";
const EMP = "33333333-3333-4333-8333-333333333333";
// 2099-01-05 es lunes (day_of_week 1).
const DATE = "2099-01-05";

function baseTables(overrides: Record<string, any> = {}) {
  return {
    rate_limit_log: {},
    businesses: { row: { id: BIZ, timezone: "America/Santo_Domingo" } },
    services: { row: { id: SVC, duration_minutes: 60 } },
    // Sin empleados por defecto: regla por negocio.
    employees: { list: [] },
    subscriptions: { list: [] },
    availability: {
      rows: [{ day_of_week: 1, start_time: "09:00:00", end_time: "12:00:00", employee_id: null }],
    },
    users: { row: null },
    appointments: { overlapping: [] },
    ...overrides,
  };
}

function request(body: Record<string, unknown>) {
  return new NextRequest("http://localhost/api/appointments/create", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      businessId: BIZ,
      serviceId: SVC,
      date: DATE,
      startTime: "10:00",
      clientName: "Cliente Test",
      clientEmail: "Cliente@Example.com",
      ...body,
    }),
  });
}

beforeEach(() => {
  tables.current = baseTables();
  inserted.current = null;
  updates.current = [];
  mockSendBookingEmail.mockClear();
  mockGetUser.mockResolvedValue({ data: { user: null } });
  mockCreateUser.mockClear();
  mockCreateUser.mockResolvedValue({ data: { user: { id: "new-user" } }, error: null });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("POST /api/appointments/create", () => {
  it("crea la cita pendiente y calcula end_time en el servidor", async () => {
    const res = await POST(request({ endTime: "23:59" }));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json).toMatchObject({ id: "appt-1", startTime: "10:00", endTime: "11:00" });
    expect(json.cancelToken).toBe(inserted.current.cancel_token);
    expect(inserted.current).toMatchObject({
      business_id: BIZ,
      service_id: SVC,
      client_id: null,
      client_identity_verified: false,
      client_contact_name: "Cliente Test",
      client_contact_email: "cliente@example.com",
      client_contact_phone: null,
      employee_id: null,
      date: DATE,
      start_time: "10:00",
      end_time: "11:00",
      status: "pending",
    });
    expect(inserted.current.cancel_token).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("envía el correo de reserva pendiente desde el servidor", async () => {
    const res = await POST(request({}));
    expect(res.status).toBe(201);
    expect(mockSendBookingEmail).toHaveBeenCalledWith(expect.anything(), "appt-1", {
      kind: "pending",
    });
  });

  it("guarda el teléfono de la cuenta verificada si estaba vacío", async () => {
    mockGetUser.mockResolvedValue({ data: { user: {
      id: "user-sesion", email: "cliente@example.com", email_confirmed_at: "2026-12-01",
    } } });
    const res = await POST(request({ clientPhone: " 809-555-0101 " }));
    expect(res.status).toBe(201);
    const phoneUpdate = updates.current.find((u) => u.table === "users");
    expect(phoneUpdate?.payload).toEqual({ phone: "809-555-0101" });
    expect(phoneUpdate?.or).toBe("phone.is.null,phone.eq.");
  });

  it("una reserva de invitado guarda el teléfono en la reserva, no en el perfil", async () => {
    const res = await POST(request({ clientPhone: "809-555-0101" }));
    expect(res.status).toBe(201);
    expect(inserted.current.client_contact_phone).toBe("809-555-0101");
    expect(mockCreateUser).not.toHaveBeenCalled();
    expect(updates.current.find((u) => u.table === "users")).toBeUndefined();
  });

  it("una sesión sin correo verificado no confirma la reserva", async () => {
    mockGetUser.mockResolvedValue({ data: { user: {
      id: "user-sesion", email: "cliente@example.com", email_confirmed_at: null,
    } } });
    const res = await POST(request({ clientPhone: "809-555-0101" }));
    expect(res.status).toBe(403);
    expect(inserted.current).toBeNull();
    expect(updates.current).toEqual([]);
  });

  it("una sesión con otro correo no sustituye la cuenta de la reserva", async () => {
    mockGetUser.mockResolvedValue({ data: { user: {
      id: "user-sesion", email: "otro@example.com", email_confirmed_at: "2026-12-01",
    } } });
    const res = await POST(request({ clientPhone: "809-555-0101" }));
    expect(res.status).toBe(403);
    expect(inserted.current).toBeNull();
    expect(updates.current).toEqual([]);
    expect(mockCreateUser).not.toHaveBeenCalled();
  });

  it("sin teléfono no toca el perfil del cliente", async () => {
    await POST(request({}));
    expect(updates.current.find((u) => u.table === "users")).toBeUndefined();
  });

  it("no envía correo si la reserva falla", async () => {
    tables.current = baseTables({ appointments: { overlapping: [{ id: "otra" }] } });
    await POST(request({}));
    expect(mockSendBookingEmail).not.toHaveBeenCalled();
  });

  it("cliente recurrente sin sesión: conserva sus contactos sin vincular una cuenta", async () => {
    tables.current = baseTables({ users: { row: { id: "client-existente" } } });
    const res = await POST(request({}));
    expect(res.status).toBe(201);
    expect(inserted.current.client_id).toBeNull();
    expect(inserted.current.client_identity_verified).toBe(false);
    expect(inserted.current.client_contact_email).toBe("cliente@example.com");
    expect(mockCreateUser).not.toHaveBeenCalled();
  });

  it("con sesión usa el usuario de la sesión", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-sesion", email: "cliente@example.com", email_confirmed_at: "2026-12-01" } } });
    const res = await POST(request({}));
    expect(res.status).toBe(201);
    expect(inserted.current.client_id).toBe("user-sesion");
    expect(inserted.current.client_identity_verified).toBe(true);
    expect(mockCreateUser).not.toHaveBeenCalled();
  });

  it("devuelve 409 si se solapa con otra cita del negocio", async () => {
    tables.current = baseTables({ appointments: { overlapping: [{ id: "otra" }] } });
    const res = await POST(request({}));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Ese horario ya no está disponible, elige otro.");
    expect(inserted.current).toBeNull();
  });

  it("devuelve 409 si la base rechaza el insert por el exclusion constraint (23P01)", async () => {
    tables.current = baseTables({
      appointments: { overlapping: [], insertError: { code: "23P01", message: "conflicting key" } },
    });
    const res = await POST(request({}));
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.error).toBe("Ese horario ya no está disponible, elige otro.");
    expect(JSON.stringify(json)).not.toMatch(/conflicting/);
  });

  it("devuelve 400 si la hora ya pasó en la zona del negocio", async () => {
    // 15:00 UTC = 11:00 en Santo Domingo.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${DATE}T15:00:00Z`));
    const res = await POST(request({ startTime: "10:00" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/pasó/);
    expect(inserted.current).toBeNull();
  });

  it("devuelve 400 si la cita no cabe en el horario", async () => {
    const res = await POST(request({ startTime: "11:30" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/fuera del horario/);
  });

  it("con empleado sin horario propio valida contra el horario del negocio", async () => {
    tables.current = baseTables({ employees: { list: [{ id: EMP, created_at: "2026-01-01" }] } });
    const res = await POST(request({ employeeId: EMP }));
    expect(res.status).toBe(201);
    expect(inserted.current.employee_id).toBe(EMP);
  });

  it("devuelve 400 si el empleado no pertenece al negocio o no está activo", async () => {
    tables.current = baseTables({ employees: { list: [] } });
    const res = await POST(request({ employeeId: EMP }));
    expect(res.status).toBe(400);
  });

  describe("con equipo", () => {
    const EMP2 = "44444444-4444-4444-8444-444444444444";
    const team = [
      { id: EMP, created_at: "2026-01-01" },
      { id: EMP2, created_at: "2026-02-01" },
    ];

    it("«Quien esté disponible» asigna al empleado libre con menos citas ese día", async () => {
      tables.current = baseTables({
        employees: { list: team },
        appointments: {
          overlapping: [],
          rows: [{ start_time: "09:00:00", end_time: "10:00:00", employee_id: EMP }],
        },
      });
      const res = await POST(request({}));
      expect(res.status).toBe(201);
      expect(inserted.current.employee_id).toBe(EMP2);
    });

    it("en empate asigna al más antiguo", async () => {
      tables.current = baseTables({ employees: { list: team } });
      const res = await POST(request({}));
      expect(res.status).toBe(201);
      expect(inserted.current.employee_id).toBe(EMP);
    });

    it("una cita de otro empleado a la misma hora no bloquea", async () => {
      tables.current = baseTables({
        employees: { list: team },
        appointments: {
          overlapping: [],
          rows: [{ start_time: "10:00:00", end_time: "11:00:00", employee_id: EMP }],
        },
      });
      const res = await POST(request({}));
      expect(res.status).toBe(201);
      expect(inserted.current.employee_id).toBe(EMP2);
    });

    it("una cita antigua sin empleado no bloquea a los empleados", async () => {
      tables.current = baseTables({
        employees: { list: team },
        appointments: {
          overlapping: [],
          rows: [{ start_time: "10:00:00", end_time: "11:00:00", employee_id: null }],
        },
      });
      const res = await POST(request({}));
      expect(res.status).toBe(201);
      expect(inserted.current.employee_id).toBe(EMP);
    });

    it("409 si nadie está libre en esa franja", async () => {
      tables.current = baseTables({
        employees: { list: team },
        appointments: {
          overlapping: [],
          rows: [
            { start_time: "10:00:00", end_time: "11:00:00", employee_id: EMP },
            { start_time: "09:30:00", end_time: "10:30:00", employee_id: EMP2 },
          ],
        },
      });
      const res = await POST(request({}));
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe("Ese horario ya no está disponible, elige otro.");
      expect(inserted.current).toBeNull();
    });

    it("con empleado elegido revisa el solape solo de ese empleado", async () => {
      tables.current = baseTables({ employees: { list: team } });
      const res = await POST(request({ employeeId: EMP2 }));
      expect(res.status).toBe(201);
      expect(inserted.current.employee_id).toBe(EMP2);
    });
  });

  it("devuelve 400 si el servicio no pertenece al negocio o está inactivo", async () => {
    tables.current = baseTables({ services: { row: null } });
    const res = await POST(request({}));
    expect(res.status).toBe(400);
  });

  it("devuelve 400 con datos inválidos", async () => {
    const res = await POST(request({ clientEmail: "no-es-email" }));
    expect(res.status).toBe(400);
  });

  it("no filtra detalles internos si el insert falla", async () => {
    tables.current = baseTables({
      appointments: { overlapping: [], insertError: { code: "42501", message: "rls secreto" } },
    });
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(request({}));
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toMatch(/No se pudo reservar/);
    expect(JSON.stringify(json)).not.toMatch(/rls secreto/);
    errSpy.mockRestore();
  });
});
