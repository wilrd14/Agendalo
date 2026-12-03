import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");

  if (code || (tokenHash && type === "email")) {
    const supabase = await createClient();
    const result = code
      ? await supabase.auth.exchangeCodeForSession(code)
      : await supabase.auth.verifyOtp({ token_hash: tokenHash!, type: "email" });
    if (!result.error && result.data.user?.email_confirmed_at) {
      return NextResponse.redirect(new URL("/onboarding", request.url));
    }
  }
  return NextResponse.redirect(new URL("/verify-email", request.url));
}
