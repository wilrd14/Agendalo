// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { exchangeCodeForSession, verifyOtp } = vi.hoisted(() => ({
  exchangeCodeForSession: vi.fn(),
  verifyOtp: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { exchangeCodeForSession, verifyOtp } }),
}));

import { GET } from "./route";

const request = (query: string) => new NextRequest("http://localhost/auth/confirm" + query);
beforeEach(() => vi.clearAllMocks());

describe("Confirmación de correo", () => {
  it("intercambia un código válido y abre la elección de plan", async () => {
    exchangeCodeForSession.mockResolvedValueOnce({ data: { user: { email_confirmed_at: "2026-12-03" } } });
    const response = await GET(request("?code=example&next=https://example.com"));
    expect(response.headers.get("location")).toBe("http://localhost/onboarding");
    expect(exchangeCodeForSession).toHaveBeenCalledWith("example");
  });

  it("admite la plantilla SSR con TokenHash", async () => {
    verifyOtp.mockResolvedValueOnce({ data: { user: { email_confirmed_at: "2026-12-03" } } });
    const response = await GET(request("?token_hash=example&type=email"));
    expect(response.headers.get("location")).toBe("http://localhost/onboarding");
    expect(verifyOtp).toHaveBeenCalledWith({ type: "email", token_hash: "example" });
  });

  it("no permite entrar al onboarding con el correo sin confirmar", async () => {
    exchangeCodeForSession.mockResolvedValueOnce({ data: { user: {} }, error: null });
    const response = await GET(request("?code=invalid"));
    expect(response.headers.get("location")).toBe("http://localhost/verify-email");
  });
});
