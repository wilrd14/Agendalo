import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { mockCapture, mockCreateUser, mockSendEmail, fromImpl } = vi.hoisted(() => {
  return {
    mockCapture: vi.fn(),
    mockCreateUser: vi.fn(),
    mockSendEmail: vi.fn(),
    fromImpl: { current: null as null | ((table: string) => any) },
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: (table: string) => {
      if (fromImpl.current) return fromImpl.current(table);
      return {};
    },
    auth: { admin: { createUser: mockCreateUser } },
  }),
}));

vi.mock("@/lib/paypal", () => ({
  capturePaypalOrder: mockCapture,
}));

vi.mock("@/lib/appointment-emails", () => ({
  sendBookingEmail: mockSendEmail,
}));

import { finalizePaypalPayment } from "@/lib/service-payment";

// Far enough in the future that "past appointment" / "expired session"
// checks never trigger unless a test explicitly overrides them.
const futureDate = "2099-01-15";

const session = {
  id: "sess-1",
  status: "pending",
  paypal_order_id: "ORD-X",
  business_id: "biz-1",
  service_id: "svc-1",
  client_email: "cliente@example.com",
  client_name: "Cliente Test",
  appointment_date: futureDate,
  start_time: "10:00",
  end_time: "11:00",
  notes: "nota",
  cancel_token: "tok",
  amount_usd: 16.67,
  amount_dop: 1000,
  currency: "DOP",
  session_type: "full",
  expires_at: "2099-01-15T09:00:00.000Z",
};

function makeQuery(handlers: Record<string, any> | undefined) {
  const q: any = {};
  const chain = (returnValue: any) => vi.fn().mockReturnValue(returnValue);
  q.select = chain(q);
  q.eq = chain(q);
  q.in = chain(q);
  q.lt = chain(q);
  q.gt = chain(q);
  q.order = chain(q);

  // Terminal methods resolve to { data, error }. Default to "no overlap /
  // no rows" so tests that don't care about the overlap check keep passing.
  q.limit = vi.fn().mockResolvedValue(
    handlers?.limit ? undefined : { data: [], error: null }
  );
  if (handlers?.limit) {
    q.limit = vi.fn().mockImplementation(handlers.limit);
  }

  q.maybeSingle = handlers?.maybeSingle
    ? vi.fn().mockImplementation(handlers.maybeSingle)
    : vi.fn().mockResolvedValue({ data: null, error: null });

  q.insert = handlers?.insert
    ? vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        single: vi.fn().mockImplementation(handlers.insert),
      })
    : vi.fn().mockResolvedValue({ data: null, error: null });

  // Default update: `.eq()` resolves like a query and also allows a final
  // `.or()` (saveClientPhoneIfEmpty).
  const updateResult = () => {
    const r: any = Promise.resolve({ data: null, error: null });
    r.or = handlers?.or ?? vi.fn().mockResolvedValue({ data: null, error: null });
    return r;
  };
  q.update = handlers?.update
    ? vi.fn().mockReturnValue({ eq: vi.fn().mockImplementation(handlers.update) })
    : vi.fn().mockReturnValue({ eq: vi.fn().mockImplementation(updateResult) });

  q.single = vi.fn();

  // Consultas que se esperan sin terminal (availability, citas del día).
  if (handlers?.rows) {
    q.then = (resolve: any) => resolve({ data: handlers.rows, error: null });
  }

  return q;
}

function makeBuilder(handlers: Record<string, any>) {
  return (table: string) => makeQuery(handlers[table]);
}

function setQueries(handlers: Record<string, any>) {
  fromImpl.current = makeBuilder(handlers);
}

beforeEach(() => {
  mockCapture.mockReset();
  mockCreateUser.mockReset();
  mockSendEmail.mockReset();
  mockSendEmail.mockResolvedValue({ ok: true, data: { id: "email-1" } });
  fromImpl.current = null;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("finalizePaypalPayment", () => {
  it("devuelve error si la sesión no existe", async () => {
    setQueries({
      payment_sessions: {
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      },
    });

    const result = await finalizePaypalPayment("no-existe", "ORD-X");
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/no encontrada/);
  });

  it("es idempotente si ya está completado", async () => {
    setQueries({
      payment_sessions: {
        maybeSingle: vi.fn().mockResolvedValue({
          data: { ...session, status: "completed" },
          error: null,
        }),
      },
    });

    const result = await finalizePaypalPayment("sess-1", "ORD-X");
    expect(result.success).toBe(true);
    expect(result.alreadyCompleted).toBe(true);
  });

  it("rechaza si el orderId no coincide", async () => {
    setQueries({
      payment_sessions: {
        maybeSingle: vi.fn().mockResolvedValue({
          data: { ...session, paypal_order_id: "ORD-OTRA" },
          error: null,
        }),
      },
    });

    const result = await finalizePaypalPayment("sess-1", "ORD-X");
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/no coincide/);
  });

  it("rechaza si paypal_order_id es null (M-1: sin excepción por NULL)", async () => {
    setQueries({
      payment_sessions: {
        maybeSingle: vi.fn().mockResolvedValue({
          data: { ...session, paypal_order_id: null },
          error: null,
        }),
      },
    });

    const result = await finalizePaypalPayment("sess-1", "ORD-X");
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/no coincide/);
  });

  it("rechaza si la sesión de pago ya expiró (M-5)", async () => {
    setQueries({
      payment_sessions: {
        maybeSingle: vi.fn().mockResolvedValue({
          data: { ...session, expires_at: "2000-01-01T00:00:00.000Z" },
          error: null,
        }),
      },
    });

    const result = await finalizePaypalPayment("sess-1", "ORD-X");
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/expir/);
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("rechaza si la fecha de la cita ya pasó (M-4)", async () => {
    setQueries({
      payment_sessions: {
        maybeSingle: vi.fn().mockResolvedValue({
          data: { ...session, appointment_date: "2000-01-01" },
          error: null,
        }),
      },
    });

    const result = await finalizePaypalPayment("sess-1", "ORD-X");
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/pasó/);
  });

  it("mide si la cita ya pasó en la zona del negocio, no en la del servidor", async () => {
    // 01:30 UTC del 5 nov = 21:30 del 4 nov en Santo Domingo (UTC-4).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-05T01:30:00Z"));
    try {
      const at = (start_time: string) =>
        setQueries({
          payment_sessions: {
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                ...session,
                appointment_date: "2026-11-04",
                start_time,
                end_time: "23:00",
                expires_at: null,
              },
              error: null,
            }),
          },
          businesses: {
            maybeSingle: vi.fn().mockResolvedValue({
              data: { name: "Mi Negocio", timezone: "America/Santo_Domingo" },
              error: null,
            }),
          },
        });

      at("21:00");
      const past = await finalizePaypalPayment("sess-1", "ORD-X");
      expect(past.error).toMatch(/pasó/);

      // 22:00 del 4 nov aún no llega en RD (en UTC ya habría pasado).
      at("22:00");
      mockCapture.mockResolvedValueOnce({ captureId: "C", status: "DECLINED", amount: {} });
      const future = await finalizePaypalPayment("sess-1", "ORD-X");
      expect(future.error).not.toMatch(/pasó/);
      expect(mockCapture).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("rechaza si ya existe una cita solapada (M-4)", async () => {
    setQueries({
      payment_sessions: {
        maybeSingle: vi.fn().mockResolvedValue({ data: session, error: null }),
      },
      appointments: {
        limit: vi.fn().mockResolvedValue({ data: [{ id: "existing-appt" }], error: null }),
      },
    });

    const result = await finalizePaypalPayment("sess-1", "ORD-X");
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/horario/);
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("propaga error si el capture falla", async () => {
    setQueries({
      payment_sessions: {
        maybeSingle: vi.fn().mockResolvedValue({ data: session, error: null }),
      },
    });
    mockCapture.mockRejectedValueOnce(new Error("PayPal capture failed: 422"));

    const result = await finalizePaypalPayment("sess-1", "ORD-X");
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/No se pudo procesar el pago/);
  });

  it("crea cita + pago + marca sesión completada (cliente existente)", async () => {
    setQueries({
      payment_sessions: {
        maybeSingle: vi.fn().mockResolvedValue({ data: session, error: null }),
        update: vi.fn().mockResolvedValue({ data: null, error: null }),
      },
      users: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: "client-1" }, error: null }),
      },
      services: {
        maybeSingle: vi.fn().mockResolvedValue({
          data: { name: "Consulta de equipos" },
          error: null,
        }),
      },
      businesses: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { name: "Mi Negocio" }, error: null }),
      },
      appointments: {
        insert: vi.fn().mockResolvedValue({ data: { id: "appt-1" }, error: null }),
      },
      payments: {
        insert: vi.fn().mockResolvedValue({ data: null, error: null }),
      },
    });

    mockCapture.mockResolvedValueOnce({
      captureId: "CAP-123",
      status: "COMPLETED",
      amount: { value: "16.67", currency_code: "USD" },
    });

    const result = await finalizePaypalPayment("sess-1", "ORD-X");

    expect(result.success).toBe(true);
    expect(result.appointmentId).toBe("appt-1");
    expect(result.paidAmount).toBe(16.67);
    expect(mockCapture).toHaveBeenCalledWith("ORD-X");
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).toHaveBeenCalledWith(expect.anything(), "appt-1", {
      kind: "paid",
      usd: 16.67,
      local: 1000,
      currency: "DOP",
    });
  });

  it("pasa el empleado de la sesión a la cita, guarda el teléfono y avisa del depósito", async () => {
    const apptInsert = vi.fn().mockResolvedValue({ data: { id: "appt-9" }, error: null });
    const phoneOr = vi.fn().mockResolvedValue({ data: null, error: null });
    let apptPayload: any = null;
    setQueries({
      payment_sessions: {
        maybeSingle: vi.fn().mockResolvedValue({
          data: {
            ...session,
            employee_id: "emp-ana",
            client_phone: "809-555-0101",
            session_type: "deposit",
            amount_dop: 200,
            amount_usd: 3.33,
          },
          error: null,
        }),
        update: vi.fn().mockResolvedValue({ data: null, error: null }),
      },
      users: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: "client-1" }, error: null }),
        or: phoneOr,
      },
      businesses: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { name: "Mi Negocio" }, error: null }),
      },
      employees: {
        limit: vi.fn().mockResolvedValue({
          data: [{ id: "emp-ana", name: "Ana", specialty: null, created_at: "2026-01-01" }],
          error: null,
        }),
      },
      appointments: { insert: apptInsert },
      payments: { insert: vi.fn().mockResolvedValue({ data: null, error: null }) },
    });
    const realFrom = fromImpl.current!;
    fromImpl.current = (table: string) => {
      const q = realFrom(table);
      if (table === "appointments") {
        const insert = q.insert;
        q.insert = vi.fn((payload: any) => {
          apptPayload = payload;
          return insert(payload);
        });
      }
      return q;
    };

    mockCapture.mockResolvedValueOnce({
      captureId: "CAP-9",
      status: "COMPLETED",
      amount: { value: "3.33", currency_code: "USD" },
    });

    const result = await finalizePaypalPayment("sess-1", "ORD-X");
    expect(result.success).toBe(true);
    expect(apptPayload).toMatchObject({
      employee_id: "emp-ana",
      deposit_amount: 200,
      deposit_status: "paid",
    });
    expect(phoneOr).toHaveBeenCalledWith("phone.is.null,phone.eq.");
    expect(mockSendEmail).toHaveBeenCalledWith(expect.anything(), "appt-9", {
      kind: "deposit",
      usd: 3.33,
      local: 200,
      currency: "DOP",
    });
  });

  describe("«Quien esté disponible» en un negocio con empleados", () => {
    const team = [
      { id: "emp-ana", name: "Ana", specialty: null, created_at: "2026-01-01" },
      { id: "emp-luis", name: "Luis", specialty: null, created_at: "2026-02-01" },
    ];
    // 2099-01-15 es jueves (day_of_week 4).
    const businessHours = [
      { day_of_week: 4, start_time: "09:00:00", end_time: "18:00:00", employee_id: null },
    ];

    function setTeamQueries(busy: any[], apptInsert: any) {
      setQueries({
        payment_sessions: {
          maybeSingle: vi.fn().mockResolvedValue({
            data: { ...session, employee_id: null },
            error: null,
          }),
          update: vi.fn().mockResolvedValue({ data: null, error: null }),
        },
        users: { maybeSingle: vi.fn().mockResolvedValue({ data: { id: "client-1" }, error: null }) },
        employees: { limit: vi.fn().mockResolvedValue({ data: team, error: null }) },
        availability: { rows: businessHours },
        appointments: { rows: busy, insert: apptInsert },
        payments: { insert: vi.fn().mockResolvedValue({ data: null, error: null }) },
      });
    }

    it("asigna antes de insertar al empleado libre con menos citas ese día", async () => {
      let apptPayload: any = null;
      const apptInsert = vi.fn().mockResolvedValue({ data: { id: "appt-a" }, error: null });
      setTeamQueries(
        // Ana (la más antigua) ya tiene una cita ese día a otra hora.
        [{ start_time: "15:00:00", end_time: "16:00:00", employee_id: "emp-ana" }],
        apptInsert
      );
      const realFrom = fromImpl.current!;
      fromImpl.current = (table: string) => {
        const q = realFrom(table);
        if (table === "appointments") {
          const insert = q.insert;
          q.insert = vi.fn((payload: any) => {
            apptPayload = payload;
            return insert(payload);
          });
        }
        return q;
      };
      mockCapture.mockResolvedValueOnce({
        captureId: "CAP-A",
        status: "COMPLETED",
        amount: { value: "16.67", currency_code: "USD" },
      });

      const result = await finalizePaypalPayment("sess-1", "ORD-X");
      expect(result.success).toBe(true);
      expect(apptPayload.employee_id).toBe("emp-luis");
    });

    it("si nadie está libre no cobra y devuelve «Ese horario ya no está disponible»", async () => {
      setTeamQueries(
        [
          { start_time: "10:00:00", end_time: "11:00:00", employee_id: "emp-ana" },
          { start_time: "10:30:00", end_time: "11:30:00", employee_id: "emp-luis" },
        ],
        vi.fn()
      );
      const result = await finalizePaypalPayment("sess-1", "ORD-X");
      expect(result.success).toBe(false);
      expect(result.error).toBe("Ese horario ya no está disponible, elige otro.");
      expect(mockCapture).not.toHaveBeenCalled();
    });
  });

  it("rechaza una sesión cancelada (el cliente volvió de PayPal sin pagar)", async () => {
    setQueries({
      payment_sessions: {
        maybeSingle: vi.fn().mockResolvedValue({
          data: { ...session, status: "cancelled" },
          error: null,
        }),
      },
    });
    const result = await finalizePaypalPayment("sess-1", "ORD-X");
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/canceló/);
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("crea el usuario cliente vía admin si no existe", async () => {
    setQueries({
      payment_sessions: {
        maybeSingle: vi.fn().mockResolvedValue({ data: session, error: null }),
        update: vi.fn().mockResolvedValue({ data: null, error: null }),
      },
      users: {
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      },
      services: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { name: "Consulta" }, error: null }),
      },
      businesses: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { name: "Mi Negocio" }, error: null }),
      },
      appointments: {
        insert: vi.fn().mockResolvedValue({ data: { id: "appt-2" }, error: null }),
      },
      payments: {
        insert: vi.fn().mockResolvedValue({ data: null, error: null }),
      },
    });

    mockCreateUser.mockResolvedValueOnce({
      data: { user: { id: "new-user-1" } },
      error: null,
    });
    mockCapture.mockResolvedValueOnce({
      captureId: "CAP-2",
      status: "COMPLETED",
      amount: { value: "16.67", currency_code: "USD" },
    });

    const result = await finalizePaypalPayment("sess-1", "ORD-X");

    expect(result.success).toBe(true);
    expect(mockCreateUser).toHaveBeenCalledTimes(1);
  });

  it("marca la sesión como failed si la cita no se pudo crear tras capturar el pago (M-2 best-effort)", async () => {
    const updateSpy = vi.fn().mockResolvedValue({ data: null, error: null });
    setQueries({
      payment_sessions: {
        maybeSingle: vi.fn().mockResolvedValue({ data: session, error: null }),
        update: updateSpy,
      },
      users: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: "client-1" }, error: null }),
      },
      services: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { name: "Consulta" }, error: null }),
      },
      businesses: {
        maybeSingle: vi.fn().mockResolvedValue({ data: { name: "Mi Negocio" }, error: null }),
      },
      appointments: {
        insert: vi.fn().mockResolvedValue({ data: null, error: { message: "insert failed" } }),
      },
    });

    mockCapture.mockResolvedValueOnce({
      captureId: "CAP-3",
      status: "COMPLETED",
      amount: { value: "16.67", currency_code: "USD" },
    });

    const result = await finalizePaypalPayment("sess-1", "ORD-X");

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/No se pudo procesar el pago/);
    expect(updateSpy).toHaveBeenCalled();
  });
});
