import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { acquireAccountOperation, releaseAccountOperation } from "@/lib/account-operation";
import { prepareSubscriptionForAccountClosure } from "@/lib/subscriptions";
import { createClient, createServiceClient } from "@/lib/supabase/server";

export const maxDuration = 60;

const CONFIRMATION = "ELIMINAR";

function failure(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

async function clearBusinessAssets(service: SupabaseClient, businessId: string) {
  const bucket = service.storage.from("business-assets");
  const folder = `businesses/${businessId}`;
  const pageSize = 100;

  // App uploads use flat UUID filenames in this exact owner-verified prefix.
  // Delete the first page repeatedly so removal never changes our offset.
  for (let page = 0; page < 50; page++) {
    const { data, error } = await bucket.list(folder, { limit: pageSize, sortBy: { column: "name", order: "asc" } });
    if (error || !data || data.some((item) => !item.id || item.name.includes("/") || item.name === "." || item.name === "..")) return false;
    if (!data.length) return true;
    const { error: removeError } = await bucket.remove(data.map(({ name }) => `${folder}/${name}`));
    if (removeError) return false;
  }

  return false;
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const siteOrigin = new URL(process.env.NEXT_PUBLIC_SITE_URL || request.url).origin;
  if (origin && origin !== siteOrigin) {
    return failure("Solicitud no autorizada.", 403);
  }

  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.email || !user.email_confirmed_at) {
      return failure("Inicia sesión para cerrar tu cuenta.", 401);
    }

    const body = await request.json().catch(() => null);
    if (body?.confirmation !== CONFIRMATION || typeof body.password !== "string" || !body.password.length || body.password.length > 1024) {
      return failure("Escribe ELIMINAR e ingresa tu contraseña actual.", 400);
    }

    // Isolated fresh sign-in: use the authenticated account's email only.
    // Don't replace or add browser cookies or persist the password/session.
    const reauthentication = createSupabaseClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
    );
    const { data: confirmed, error: reauthenticationError } = await reauthentication.auth.signInWithPassword({
      email: user.email,
      password: body.password,
    });
    if (reauthenticationError || confirmed.user?.id !== user.id) {
      return failure("No pudimos verificar tu contraseña. Inténtalo de nuevo.", 403);
    }
    // Revoke just the disposable reauthentication session, not the user's
    // original browser session (they may need to retry after a billing error).
    await reauthentication.auth.signOut({ scope: "local" });

    const service = createServiceClient();
    let token: string | null;
    try {
      token = await acquireAccountOperation(service, user.id);
    } catch (error) {
      const cause = error instanceof Error ? error.cause : undefined;
      const code = cause && typeof cause === "object" && "code" in cause ? cause.code : undefined;
      if (code === "PGRST202" || code === "PGRST205" || code === "42883" || code === "42P01") {
        console.error("account_delete_schema_unavailable", { code });
        return failure("El cierre de cuenta aún no está habilitado en este entorno. No se eliminó tu cuenta.", 503);
      }
      throw error;
    }
    if (!token) return failure("Hay otra operación de cuenta en curso. Intenta de nuevo en un momento.", 409);

    try {
      const { data: businesses, error: businessError } = await service
        .from("businesses").select("id").eq("owner_id", user.id);
      if (businessError || !businesses) return failure("No pudimos comprobar tus negocios. No se eliminó la cuenta.", 503);

      const { data: checkout, error: checkoutError } = await service.from("onboarding_trial_checkouts")
        .select("paypal_subscription_id,paddle_subscription_id,paddle_transaction_id").eq("owner_id",user.id).maybeSingle();
      if (checkoutError) return failure("No pudimos revisar tu prueba. No se eliminó la cuenta.", 503);
      if (checkout && !await prepareSubscriptionForAccountClosure(service, {
        id: user.id, status: "approval_pending", requires_server_activation: true,
        paypal_subscription_id: checkout.paypal_subscription_id,
        paddle_subscription_id: checkout.paddle_subscription_id,
        paddle_transaction_id: checkout.paddle_transaction_id,
      })) return failure("No pudimos confirmar el estado de tu prueba con el proveedor de pagos. No se eliminó la cuenta.", 502);

      for (const { id } of businesses) {
        // Expired is included because billing may expire a local checkout
        // before PayPal has made the external approval link terminal.
        const { data: subscriptions, error: readError } = await service.from("subscriptions")
          .select("id, status, paypal_subscription_id, paddle_subscription_id, paddle_transaction_id, current_period_end, requires_server_activation")
          .eq("business_id", id)
          .in("status", ["active", "past_due", "approval_pending", "expired"]);
        if (readError || !subscriptions) {
          return failure("No pudimos revisar tu facturación. No se eliminó la cuenta.", 503);
        }
        for (const subscription of subscriptions) {
          const cancelled = await prepareSubscriptionForAccountClosure(service, subscription);
          if (!cancelled) {
            return failure("El proveedor de pagos no confirmó la cancelación de una suscripción. No se eliminó tu cuenta. Revisa Facturación o contacta con soporte antes de reintentar.", 502);
          }
        }
      }

      for (const { id } of businesses) {
        if (!(await clearBusinessAssets(service, id))) {
          return failure("No pudimos completar la limpieza de los archivos del negocio. La cuenta sigue activa. Puedes reintentar.", 503);
        }
      }

      // The schema cascades the user's profile and owned businesses, and sets
      // employee.user_id to NULL for employee records owned by other businesses.
      const { error: deletionError } = await service.auth.admin.deleteUser(user.id);
      if (deletionError) return failure("No pudimos eliminar la cuenta. Puedes reintentar.", 503);

      // The DB cascade deleted the lease. Auth may already reject sign-out;
      // that does not undo the successfully deleted account.
      try { await supabase.auth.signOut({ scope: "local" }); } catch { /* already deleted */ }
      return NextResponse.json({ deleted: true });
    } finally {
      try { await releaseAccountOperation(service, user.id, token); } catch { /* lease expires */ }
    }
  } catch {
    return failure("No pudimos completar el cierre de tu cuenta. Intenta de nuevo.", 503);
  }
}
