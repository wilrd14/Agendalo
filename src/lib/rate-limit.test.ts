// @vitest-environment node
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getClientIp, isRateLimited } from "./rate-limit";

afterEach(() => vi.unstubAllEnvs());

describe("rate limit configuration", () => {
  it("uses a stable opaque key for a normal request from the configured ingress", () => {
    vi.stubEnv("RATE_LIMIT_TRUSTED_IP_HEADER", "x-real-ip");
    vi.stubEnv("RATE_LIMIT_KEY_SECRET", "stable-test-key");
    const request = new Request("http://localhost/", { headers: { "x-real-ip": "192.0.2.1" } });
    expect(getClientIp(request)).toMatch(/^[a-f0-9]{64}$/);
    expect(getClientIp(request)).toBe(getClientIp(request));
  });

  it("calls the database for an anonymous shared budget", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: false, error: null });
    const client = { rpc } as unknown as SupabaseClient;
    expect(await isRateLimited(client, "appointments", "unknown", { limit: 5, windowMinutes: 10 })).toBe(false);
    expect(rpc).toHaveBeenCalledWith("consume_rate_limit", {
      p_route: "appointments", p_client_key: "unknown", p_limit: 40, p_window_seconds: 600,
    });
  });

  it("does not skip the rule when the database is unavailable", async () => {
    const client = { rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "unavailable" } }) } as unknown as SupabaseClient;
    expect(await isRateLimited(client, "appointments", "unknown", { limit: 5, windowMinutes: 10 })).toBe(true);
  });
});
