// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const m = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), checkout: vi.fn(), status: vi.fn(), lease: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: m.getUser } }),
  createServiceClient: () => ({
    rpc: m.rpc,
    from: (table: string) => ({
      select: () => {
        const q = { eq: () => q, maybeSingle: table === "subscriptions"
          ? async () => ({ data: { id: "sample" } }) : m.checkout };
        return q;
      },
      update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
    }),
  }),
}));
vi.mock("@/lib/paypal", () => ({ getPaypalSubscription: m.status }));
vi.mock("@/lib/account-operation", () => ({ acquireAccountOperation: m.lease, releaseAccountOperation: vi.fn() }));
import { POST } from "./route";
const payload = {
  plan: "pro", owner_id: "not-owner",
  business: { name: "Estudio Azul", slug: "estudio-azul", phone: "8095550101", description: "", address: "" },
  hours: [{ day: 1, start: "09:00", end: "18:00" }],
  employees: [{ name: "María", specialty: "" }],
  services: [{ name: "Corte", duration: 30, price: 600 }],
  paypalEmail: "cobros@example.com", transfer: null,
};
const request = (body: unknown, origin = "http://localhost") => new NextRequest("http://localhost/api/onboarding", {
  method: "POST", headers: { origin }, body: JSON.stringify(body),
});
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost");
  m.getUser.mockResolvedValue({ data: { user: { id: "u1", email: "owner@example.com", email_confirmed_at: "2026-12-03" } } });
  m.lease.mockResolvedValue("lease");
  m.checkout.mockResolvedValue({ data: { plan: "pro", paypal_subscription_id: "I-TEST", created_at: new Date().toISOString() } });
  m.status.mockResolvedValue({ status: "APPROVED" });
  m.rpc.mockResolvedValue({ data: "business", error: null });
});
describe("POST /api/onboarding", () => {
  it("requires the correct origin, verified email and one allowed plan", async () => {
    expect((await POST(request(payload,"https://other.example"))).status).toBe(403);
    m.getUser.mockResolvedValueOnce({ data: { user: null } });
    expect((await POST(request(payload))).status).toBe(401);
    m.getUser.mockResolvedValueOnce({ data: { user: { id: "u1", email: "owner@example.com" } } });
    expect((await POST(request(payload))).status).toBe(403);
    expect((await POST(request({ ...payload, plan: "basic" }))).status).toBe(400);
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("blocks business creation without PayPal approval for the selected plan", async () => {
    m.checkout.mockResolvedValueOnce({ data: null, error: null });
    expect((await POST(request(payload))).status).toBe(409);
    m.status.mockResolvedValueOnce({ status: "APPROVAL_PENDING" });
    expect((await POST(request(payload))).status).toBe(409);
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it("creates the business once for the authenticated owner after PayPal approves", async () => {
    const result = await POST(request(payload));
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ success: true, subscriptionId: "sample" });
    const config = Object.fromEntries(Object.entries(payload).filter(([key]) => key !== "owner_id"));
    expect(m.rpc).toHaveBeenCalledWith("complete_business_onboarding", { p_owner_id: "u1", p_config: config });
  });
});
