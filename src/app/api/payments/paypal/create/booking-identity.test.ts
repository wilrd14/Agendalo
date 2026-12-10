// @vitest-environment node
import { NextRequest } from "next/server";
import { AuthSessionMissingError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { authGetUser, insertSession, createOrder } = vi.hoisted(() => ({
  authGetUser: vi.fn(),
  insertSession: vi.fn(),
  createOrder: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: authGetUser } }),
  createServiceClient: () => ({
    from: (table: string) => {
      if (table === "payment_sessions") {
        return {
          insert: insertSession,
          update: () => ({ eq: async () => ({ error: null }) }),
        };
      }
      const rows: Record<string, unknown> = {
        businesses: { deposit_required: true, deposit_type: "fixed", deposit_fixed_amount: 600 },
        services: { id: "22222222-2222-4222-8222-222222222222", price: 1200, currency: "DOP", name: "Consulta" },
        business_payment_methods: { is_enabled: true, paypal_email: "shop@example.test", paypal_conversion_rate: 60 },
      };
      const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: rows[table], error: null }) };
      return query;
    },
  }),
}));
vi.mock("@/lib/booking", () => ({
  resolveSlotEmployee: vi.fn(async () => ({ ok: true, employeeId: null })),
}));
vi.mock("@/lib/plans", () => ({
  getPayPalEligibility: vi.fn(async () => ({ allowed: true, plan: "pro" })),
}));
vi.mock("@/lib/divisa", () => ({
  resolveConversionRate: vi.fn(async () => ({ rate: 60 })),
}));
vi.mock("@/lib/rate-limit", () => ({
  getClientIp: () => "unknown",
  isRateLimited: vi.fn(async () => false),
}));
vi.mock("@/lib/paypal", () => ({ createPaypalOrder: createOrder }));

import { POST as payFull } from "./route";
import { POST as payDeposit } from "../create-deposit/route";

const body = {
  businessId: "11111111-1111-4111-8111-111111111111",
  serviceId: "22222222-2222-4222-8222-222222222222",
  serviceName: "Consulta",
  clientName: " Cliente ",
  clientEmail: "Cliente@Example.test",
  clientPhone: " 809-555-0101 ",
  appointmentDate: "2099-01-05",
  startTime: "10:00",
  endTime: "11:00",
};
const request = () => new NextRequest("http://localhost/api/payments/paypal/create", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

beforeEach(() => {
  vi.resetAllMocks();
  authGetUser.mockResolvedValue({ data: { user: null }, error: new AuthSessionMissingError() });
  insertSession.mockResolvedValue({ error: null });
  createOrder.mockResolvedValue({ id: "ORDER", approveUrl: "https://example.test/approve" });
});

describe.each([["PayPal completo", payFull], ["Depósito PayPal", payDeposit]] as const)("%s", (_name, post) => {
  it("guarda los contactos de invitado sin vincular una cuenta", async () => {
    const res = await post(request());
    expect(res.status).toBe(200);
    expect(insertSession).toHaveBeenCalledWith(expect.objectContaining({
      client_name: "Cliente",
      client_email: "cliente@example.test",
      client_phone: "809-555-0101",
      verified_client_id: null,
    }));
    expect(createOrder).toHaveBeenCalledOnce();
  });

  it("conserva el ID de la sesión verificada para el retorno asíncrono", async () => {
    authGetUser.mockResolvedValue({ data: { user: {
      id: "account", email: "cliente@example.test", email_confirmed_at: "2026-12-01",
    } }, error: null });
    const res = await post(request());
    expect(res.status).toBe(200);
    expect(insertSession).toHaveBeenCalledWith(expect.objectContaining({ verified_client_id: "account" }));
  });

  it("la sesión activa requiere utilizar el correo verificado antes de iniciar el pago", async () => {
    authGetUser.mockResolvedValue({ data: { user: {
      id: "account", email: "otra@example.test", email_confirmed_at: "2026-12-01",
    } }, error: null });
    const res = await post(request());
    expect(res.status).toBe(403);
    expect(insertSession).not.toHaveBeenCalled();
    expect(createOrder).not.toHaveBeenCalled();
  });
});
