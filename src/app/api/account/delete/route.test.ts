// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(), verify: vi.fn(), signOut: vi.fn(), adminDelete: vi.fn(),
  acquire: vi.fn(), release: vi.fn(), cancel: vi.fn(), businesses: vi.fn(),
  subscriptions: vi.fn(), list: vi.fn(), remove: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { signInWithPassword: mocks.verify, signOut: mocks.signOut } }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: mocks.getUser, signOut: mocks.signOut } }),
  createServiceClient: () => ({
    auth: { admin: { deleteUser: mocks.adminDelete } },
    storage: { from: () => ({ list: mocks.list, remove: mocks.remove }) },
    from: (table: string) => ({
      select: () => ({
        eq: (...args: unknown[]) => table === "businesses"
          ? mocks.businesses(...args)
          : table === "onboarding_trial_checkouts"
            ? { maybeSingle: async () => ({ data: null, error: null }) }
            : { in: mocks.subscriptions },
      }),
    }),
  }),
}));
vi.mock("@/lib/account-operation", () => ({
  acquireAccountOperation: mocks.acquire,
  releaseAccountOperation: mocks.release,
}));
vi.mock("@/lib/subscriptions", () => ({ prepareSubscriptionForAccountClosure: mocks.cancel }));

import { POST } from "./route";

const account = { id: "owner-id", email: "owner@example.test", email_confirmed_at: "2026-12-02" };
function call(body: Record<string, unknown> = { password: "valid", confirmation: "ELIMINAR" }, origin = "https://agendalo.test") {
  return POST(new Request("https://agendalo.test/api/account/delete", {
    method: "POST", body: JSON.stringify(body),
    headers: { origin, "Content-Type": "application/json" },
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://agendalo.test");
  mocks.getUser.mockResolvedValue({ data: { user: account } });
  mocks.verify.mockResolvedValue({ data: { user: account }, error: null });
  mocks.acquire.mockResolvedValue("operation-lock");
  mocks.businesses.mockResolvedValue({ data: [{ id: "owned" }], error: null });
  mocks.subscriptions.mockResolvedValue({ data: [{ id: "sub", paypal_subscription_id: "I-ABC" }], error: null });
  mocks.cancel.mockResolvedValue(true);
  mocks.list.mockResolvedValue({ data: [], error: null });
  mocks.remove.mockResolvedValue({ error: null });
  mocks.adminDelete.mockResolvedValue({ error: null });
});

describe("POST /api/account/delete", () => {
  it("rejects third-party origins and requires an authenticated user", async () => {
    expect((await call(undefined, "https://otro.test")).status).toBe(403);
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    expect((await call()).status).toBe(401);
    expect(mocks.adminDelete).not.toHaveBeenCalled();
  });

  it("requires explicit confirmation and the current user's password", async () => {
    expect((await call({ confirmation: "OK", password: "valid" })).status).toBe(400);
    mocks.verify.mockResolvedValueOnce({ data: { user: { id: "different" } }, error: null });
    expect((await call()).status).toBe(403);
    expect(mocks.acquire).not.toHaveBeenCalled();
    expect(mocks.adminDelete).not.toHaveBeenCalled();
  });

  it("does not close the account if another subscription/account operation is in progress", async () => {
    mocks.acquire.mockResolvedValue(null);
    expect((await call()).status).toBe(409);
    expect(mocks.adminDelete).not.toHaveBeenCalled();
  });

  it("reports missing account-closure schema without touching billing or account data", async () => {
    mocks.acquire.mockRejectedValue(new Error("Operation unavailable", { cause: { code: "PGRST202" } }));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await call();
      expect(response.status).toBe(503);
      expect((await response.json()).error).toContain("No se eliminó tu cuenta");
      expect(mocks.cancel).not.toHaveBeenCalled();
      expect(mocks.remove).not.toHaveBeenCalled();
      expect(mocks.adminDelete).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it("keeps the account if PayPal cancellation cannot be confirmed", async () => {
    mocks.cancel.mockResolvedValue(false);
    expect((await call()).status).toBe(502);
    expect(mocks.subscriptions).toHaveBeenCalledWith("status", expect.arrayContaining(["approval_pending", "expired"]));
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.adminDelete).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalled();
  });

  it("keeps the account if storage cleanup fails", async () => {
    mocks.list.mockResolvedValue({ data: null, error: { status: 500 } });
    expect((await call()).status).toBe(503);
    expect(mocks.adminDelete).not.toHaveBeenCalled();
  });

  it("cancels billing and removes only owned files before deleting the session owner", async () => {
    mocks.list.mockResolvedValueOnce({ data: [{ id: "resource", name: "owned-asset.png" }], error: null });
    const response = await call({ password: "valid", confirmation: "ELIMINAR", userId: "different" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
    expect(mocks.verify).toHaveBeenCalledWith({ email: account.email, password: "valid" });
    expect(mocks.businesses).toHaveBeenCalledWith("owner_id", account.id);
    expect(mocks.remove).toHaveBeenCalledWith(["businesses/owned/owned-asset.png"]);
    expect(mocks.cancel.mock.invocationCallOrder[0]).toBeLessThan(mocks.adminDelete.mock.invocationCallOrder[0]);
    expect(mocks.remove.mock.invocationCallOrder[0]).toBeLessThan(mocks.adminDelete.mock.invocationCallOrder[0]);
    expect(mocks.adminDelete).toHaveBeenCalledWith(account.id);
  });
});
