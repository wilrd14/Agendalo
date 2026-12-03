import { isIP } from "node:net";
import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

const approvedHeaders = ["cf-connecting-ip", "x-real-ip", "x-vercel-forwarded-for"];

/** The ingress must replace this header and refuse direct traffic to the application. */
export function getClientIp(req: Request): string {
  const name = process.env.RATE_LIMIT_TRUSTED_IP_HEADER?.trim().toLowerCase();
  const secret = process.env.RATE_LIMIT_KEY_SECRET;
  if (!name || !approvedHeaders.includes(name) || !secret) return "unknown";
  const ip = req.headers.get(name)?.trim();
  if (!ip || !isIP(ip)) return "unknown";
  return createHmac("sha256", secret).update(ip.toLowerCase()).digest("hex");
}

/** Database errors and missing client identities never bypass the route budget. */
export async function isRateLimited(
  supabase: SupabaseClient,
  route: string,
  clientIp: string,
  opts: { limit: number; windowMinutes: number },
): Promise<boolean> {
  const { data, error } = await supabase.rpc("consume_rate_limit", {
    p_route: route,
    p_client_key: clientIp,
    p_limit: clientIp === "unknown" ? Math.max(opts.limit, 40) : opts.limit,
    p_window_seconds: opts.windowMinutes * 60,
  });
  if (error || typeof data !== "boolean") {
    console.error("rate_limit_unavailable", error?.code ?? "invalid_response");
    return true;
  }
  return data;
}
