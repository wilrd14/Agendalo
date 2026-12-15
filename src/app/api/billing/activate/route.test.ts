// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  auth: vi.fn(), lease: vi.fn(), release: vi.fn(), business: vi.fn(),
  sub: vi.fn(), get: vi.fn(), activate: vi.fn(), update: vi.fn(), finalize: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: m.auth } }),
  createServiceClient: () => ({
    from: (table: string) => ({
      select: () => {
        const q = { eq: () => q, maybeSingle: table === "businesses" ? m.business : m.sub };
        return q;
      },
      update: () => ({ eq: m.update }),
    }),
  }),
}));
vi.mock("@/lib/account-operation", () => ({ acquireAccountOperation: m.lease, releaseAccountOperation: m.release }));
vi.mock("@/lib/paypal", () => ({ activatePaypalSubscription: m.activate, getPaypalSubscription: m.get }));
vi.mock("@/lib/subscriptions", () => ({
  isPendingStale: () => false, cancelSupersededSubscriptions: vi.fn(), expireOtherPendingSubscriptions: vi.fn(),
}));
vi.mock("@/lib/paddle-billing", () => ({ finalizePaddleCheckout: m.finalize }));
import { POST } from "./route";

const id = "d2a0fd56-23a4-4390-a5b0-e175c3e70e06";
const origin = "https://agendalo.test";
const call = (source = origin) => POST(new NextRequest(origin + "/api/billing/activate", {
  method: "POST",
  headers: { origin: source, "Content-Type": "application/json" },
  body: JSON.stringify({ subscriptionId: id }),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", origin);
  m.auth.mockResolvedValue({ data: { user: { id: "owner" } } });
  m.lease.mockResolvedValue("lease");
  m.business.mockResolvedValue({ data: { id: "biz" } });
  m.sub.mockResolvedValue({ data: {
    id, paypal_subscription_id: "I-QA", requires_server_activation: true, status: "approval_pending",
  } });
  m.update.mockResolvedValue({ error: null });
});

describe("PayPal subscription activation", () => {
  it("never activates from another origin or during account closure", async () => {
    expect((await call("https://another.test")).status).toBe(403);
    m.lease.mockResolvedValueOnce(null);
    expect((await call()).status).toBe(409);
    expect(m.get).not.toHaveBeenCalled();
    expect(m.activate).not.toHaveBeenCalled();
  });
  it("does not activate before the buyer approves in PayPal", async () => {
    m.get.mockResolvedValue({ status: "APPROVAL_PENDING" });
    expect((await call()).status).toBe(409);
    expect(m.activate).not.toHaveBeenCalled();
    expect(m.release).toHaveBeenCalled();
  });
  it("confirms activity from PayPal before changing the local plan", async () => {
    m.get.mockResolvedValueOnce({ status: "APPROVED" }).mockResolvedValueOnce({ status: "ACTIVE" });
    expect(await (await call()).json()).toEqual({ active: true });
    expect(m.activate).toHaveBeenCalledWith("I-QA");
    expect(m.update).toHaveBeenCalledWith("id", id);
    expect(m.release).toHaveBeenCalled();
  });
});

describe("Paddle checkout confirmation", () => {
  beforeEach(() => {
    m.sub.mockResolvedValue({ data: {
      id, plan: "pro", paddle_transaction_id: "txn_1", paypal_subscription_id: null,
      requires_server_activation: true, status: "approval_pending",
    } });
  });
  it("activates only after Paddle confirms the payment", async () => {
    m.finalize.mockResolvedValueOnce("pending");
    const pending = await call();
    expect(pending.status).toBe(202);
    expect(await pending.json()).toEqual({ active: false });
    m.finalize.mockResolvedValueOnce("active");
    expect(await (await call()).json()).toEqual({ active: true });
    expect(m.finalize).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id }), { ownerId: "owner", businessId: "biz" });
    expect(m.get).not.toHaveBeenCalled();
  });
  it("rejects a transaction Paddle does not confirm for this business", async () => {
    m.finalize.mockResolvedValueOnce("failed");
    expect((await call()).status).toBe(409);
  });
});
