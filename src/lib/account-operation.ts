import type { SupabaseClient } from "@supabase/supabase-js";

export async function acquireAccountOperation(service: SupabaseClient, userId: string) {
  const token = crypto.randomUUID();
  const { data, error } = await service.rpc("acquire_account_operation", {
    p_user_id: userId,
    p_token: token,
  });
  if (error) {
    throw new Error("No se pudo preparar la operación de cuenta.", {
      cause: { code: error.code },
    });
  }
  return data === true ? token : null;
}

export async function releaseAccountOperation(service: SupabaseClient, userId: string, token: string) {
  // Only this lease holder may remove the row, including after lease expiry.
  await service.from("account_operation_leases").delete().eq("user_id", userId).eq("token", token);
}
