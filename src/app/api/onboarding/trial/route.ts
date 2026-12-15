import { NextRequest, NextResponse } from "next/server";
import { acquireAccountOperation, releaseAccountOperation } from "@/lib/account-operation";
import {
  cancelPaddleSubscription,
  cancelPaddleTransaction,
  createPaddleTrialTransaction,
  paddleEnabled,
} from "@/lib/paddle";
import { confirmPaddleSignupTrial } from "@/lib/paddle-billing";
import { createPaypalSubscription, getPaypalSubscription, cancelPaypalSubscription } from "@/lib/paypal";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { trialPlans, type TrialPlan, verifyFreeTrialPlan } from "@/lib/signup-trial";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const age = 2 * 60 * 60 * 1000;
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

const validApprovalUrl = (value: string) => {
  const u = new URL(value);
  const host = ["live", "production"].includes(process.env.PAYPAL_ENV ?? "")
    ? "www.paypal.com" : "www.sandbox.paypal.com";
  return u.protocol === "https:" && u.hostname === host && !u.username && !u.password;
};

export async function GET() {
  try {
    const auth = await createClient();
    const { data: { user } } = await auth.auth.getUser();
    if (!user?.email_confirmed_at) return fail("Confirma tu correo antes de iniciar la prueba.", 401);
    const service = createServiceClient();
    const { data, error } = await service.from("onboarding_trial_checkouts").select("*")
      .eq("owner_id", user.id).maybeSingle();
    if (error) throw error;
    if (!data || Date.now() - Date.parse(data.created_at) >= age) return NextResponse.json({ trial: null });
    // Paddle: aprobada si el webhook ya guardó la suscripción o si Paddle
    // confirma aquí el pago de la transacción.
    if (data.paddle_subscription_id || data.paddle_transaction_id) {
      const state = await confirmPaddleSignupTrial(service, user.id, data);
      if (state === "failed") return NextResponse.json({ trial: null });
      return NextResponse.json({ trial: { plan: data.plan, approved: state === "approved", approveUrl: null } });
    }
    const detail = await getPaypalSubscription(data.paypal_subscription_id);
    if (!["APPROVED","APPROVAL_PENDING"].includes(detail.status)) return NextResponse.json({ trial: null });
    return NextResponse.json({ trial: { plan: data.plan, approved: detail.status === "APPROVED",
      approveUrl: detail.status === "APPROVAL_PENDING" && validApprovalUrl(data.approval_url) ? data.approval_url : null } });
  } catch {
    return fail("No pudimos verificar la aprobación del pago. Intenta de nuevo.", 503);
  }
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin !== new URL(process.env.NEXT_PUBLIC_SITE_URL || req.url).origin) return fail("Solicitud no autorizada.", 403);
  try {
    const auth = await createClient();
    const { data: { user } } = await auth.auth.getUser();
    if (!user?.email_confirmed_at || !user.email) return fail("Confirma tu correo antes de iniciar la prueba.", 401);
    const body = await req.json().catch(() => null);
    if (body?.plan !== "basic" && body?.plan !== "pro") return fail("Elige Basic o Pro.", 400);
    const selected: TrialPlan = body.plan;
    const service = createServiceClient();
    const lease = await acquireAccountOperation(service,user.id);
    if (!lease) return fail("Hay otra operación de cuenta en curso.", 409);
    try {
      const { data: business, error: lookup } = await service.from("businesses").select("id").eq("owner_id",user.id).maybeSingle();
      if (lookup) throw lookup;
      if (business) return fail("Ya tienes un negocio. Gestiona el plan en Facturación.", 409);
      const { data: prev, error: readError } = await service.from("onboarding_trial_checkouts").select("*").eq("owner_id",user.id).maybeSingle();
      if (readError) throw readError;
      if (paddleEnabled()) {
        // Un checkout anterior pudo pagarse sin que llegara el webhook.
        let state: "approved" | "pending" | "failed" | null = prev?.paddle_subscription_id ? "approved" : null;
        if (!state && prev?.paddle_transaction_id) state = await confirmPaddleSignupTrial(service, user.id, prev);
        if (state === "approved") {
          const { data: fresh } = await service.from("onboarding_trial_checkouts")
            .select("plan,created_at,paddle_subscription_id").eq("owner_id", user.id).maybeSingle();
          if (fresh?.paddle_subscription_id && Date.now() - Date.parse(fresh.created_at) < age) {
            return fresh.plan === selected
              ? NextResponse.json({ approved: true, plan: selected })
              : fail("Ya iniciaste tu prueba con otro plan. Termina de crear tu negocio con ese plan.", 409);
          }
          // Prueba vieja sin negocio: se cancela ya para que nunca cobre.
          if (fresh?.paddle_subscription_id) await cancelPaddleSubscription(fresh.paddle_subscription_id, "immediately");
        } else if (state === "pending" && prev?.paddle_transaction_id) {
          if (!(await cancelPaddleTransaction(prev.paddle_transaction_id))) {
            return fail("Tu pago anterior se está confirmando. Espera un momento e intenta de nuevo.", 409);
          }
        }
        const txn = await createPaddleTrialTransaction(selected, user.id);
        const { error } = await service.from("onboarding_trial_checkouts").upsert({
          owner_id: user.id, plan: selected, paddle_transaction_id: txn.id, paddle_subscription_id: null,
          paypal_subscription_id: null, approval_url: null, trial_ends_at: null,
          created_at: new Date().toISOString(), approved_at: null,
        });
        if (error) throw error;
        return NextResponse.json({ transactionId: txn.id, plan: selected, email: user.email });
      }
      if (prev) {
        const detail = await getPaypalSubscription(prev.paypal_subscription_id);
        if (prev.plan === selected && Date.now() - Date.parse(prev.created_at) < age) {
          if (detail.status === "APPROVED") return NextResponse.json({ approved: true, plan: selected });
          if (detail.status === "APPROVAL_PENDING" && validApprovalUrl(prev.approval_url)) {
            return NextResponse.json({ approveUrl: prev.approval_url, plan: selected });
          }
        }
        // No server action activates a replaced checkout. If it is somehow
        // already billable, stop it before issuing another one.
        if (!["APPROVAL_PENDING","APPROVED","CANCELLED","EXPIRED"].includes(detail.status)) {
          await cancelPaypalSubscription(prev.paypal_subscription_id, "Reemplazo de prueba de Agendalo");
        }
      }
      const id = await verifyFreeTrialPlan(selected);
      if (!id) return fail("La prueba de 14 días no está configurada en PayPal. No se hizo ningún cargo.", 503);
      const checkout = await createPaypalSubscription(id, `trial:${user.id}:${selected}`, "/onboarding?paypal=return",
        new Date(Date.now() + 26 * 60 * 60 * 1000).toISOString());
      if (checkout.status !== "APPROVAL_PENDING" || !checkout.approveUrl || !validApprovalUrl(checkout.approveUrl)) {
        return fail("No se pudo iniciar una aprobación segura. No se hizo ningún cargo.", 502);
      }
      const { error } = await service.from("onboarding_trial_checkouts").upsert({
        owner_id: user.id, plan: selected, paypal_subscription_id: checkout.id,
        approval_url: checkout.approveUrl, created_at: new Date().toISOString(), approved_at: null,
      });
      if (error) throw error;
      return NextResponse.json({ approveUrl: checkout.approveUrl, plan: selected, monthlyUsd: trialPlans[selected].usd });
    } finally {
      try { await releaseAccountOperation(service,user.id,lease); } catch { /* lease expires */ }
    }
  } catch (error) {
    console.error("Onboarding trial checkout failed", error);
    return fail("No pudimos iniciar la prueba. Intenta de nuevo.", 503);
  }
}
