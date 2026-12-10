import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { getPaypalSubscription } from "@/lib/paypal";
import { signupTrialEnd } from "@/lib/signup-trial";
import {
  cancelSupersededSubscriptions,
  expireOtherPendingSubscriptions,
  expirePendingSubscription,
  isPendingStale,
  pickCurrentSubscription,
  pickPendingSubscription,
  type SubscriptionRecord,
} from "@/lib/subscriptions";

const PAYPAL_STATUS_TO_DB: Record<string, string> = {
  ACTIVE: "active",
  APPROVAL_PENDING: "approval_pending",
  APPROVED: "approval_pending",
  SUSPENDED: "past_due",
  CANCELLED: "cancelled",
  EXPIRED: "expired",
};

async function loadRows(
  supabase: SupabaseClient,
  businessId: string
): Promise<SubscriptionRecord[]> {
  const { data } = await supabase
    .from("subscriptions")
    .select("*")
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(30);
  return (data ?? []) as SubscriptionRecord[];
}

function nextBillingIso(detail: { billing_info?: { next_billing_time?: string } }) {
  const next = detail.billing_info?.next_billing_time;
  if (!next) return null;
  const d = new Date(next);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export async function POST(request: Request) {
  const expectedOrigin = new URL(process.env.NEXT_PUBLIC_SITE_URL || request.url).origin;
  if (request.headers.get("origin") !== expectedOrigin) {
    return NextResponse.json({ error: "Origen no autorizado" }, { status: 403 });
  }
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const { data: business } = await supabase
      .from("businesses")
      .select("id, name")
      .eq("owner_id", user.id)
      .maybeSingle();

    if (!business) {
      return NextResponse.json({ subscription: null, pending: null });
    }

    // Todas las escrituras van con service role: el cliente con RLS no
    // tiene UPDATE sobre `subscriptions` (ver C-1, migración 0017). Los
    // estados se derivan de la API de PayPal, nunca de lo que mande el cliente.
    const service = createServiceClient();
    let rows = await loadRows(supabase, business.id);
    const now = Date.now();

    // 1. Cambios de plan pendientes: los de más de 24 h y los duplicados
    //    caducan. En PayPal una APPROVAL_PENDING no cobra, no hace falta
    //    cancelarla allí.
    let pending = pickPendingSubscription(rows, now);
    let readyToActivate = false;
    for (const row of rows) {
      if (
        row.status === "approval_pending" &&
        row.requires_server_activation !== true &&
        row.id !== pending?.id &&
        (isPendingStale(row, now) || pending)
      ) {
        await expirePendingSubscription(service, row.id);
      }
    }

    // 2. Si el pendiente ya se aprobó en PayPal, pasa a ser el plan vigente
    //    y el anterior se da de baja (para no cobrar dos veces).
    if (pending?.paypal_subscription_id) {
      try {
        const detail = await getPaypalSubscription(pending.paypal_subscription_id);
        const mapped = PAYPAL_STATUS_TO_DB[detail.status];
        const trialEnd = pending.signup_trial ? signupTrialEnd(detail) : null;
        readyToActivate = pending.requires_server_activation === true &&
          (detail.status === "APPROVED" || (pending.signup_trial === true && detail.status === "ACTIVE" && !trialEnd));
        if (mapped === "active" && (!pending.signup_trial || trialEnd)) {
          await service
            .from("subscriptions")
            .update({
              status: "active",
              ...(trialEnd ? { trial_ends_at: trialEnd } : {}),
              current_period_end: trialEnd ?? nextBillingIso(detail) ?? pending.current_period_end,
            })
            .eq("id", pending.id);
          await cancelSupersededSubscriptions(service, business.id, pending.id);
          await expireOtherPendingSubscriptions(service, business.id, pending.id);
          pending = null;
        } else if (mapped === "cancelled" || mapped === "expired") {
          await expirePendingSubscription(service, pending.id);
          pending = null;
        }
      } catch {
        // PayPal no responde: se deja como está.
      }
    }

    rows = await loadRows(supabase, business.id);
    const current = pickCurrentSubscription(rows);
    let currentStatus = current?.status ?? null;
    let currentPeriodEnd = current?.current_period_end ?? null;

    // 3. Sincronizar la vigente con PayPal (estado y próxima renovación).
    if (current?.paypal_subscription_id) {
      try {
        const detail = await getPaypalSubscription(current.paypal_subscription_id);
        const newStatus = PAYPAL_STATUS_TO_DB[detail.status] ?? currentStatus;
        // Una cancelada conserva el fin de periodo guardado al cancelar:
        // PayPal ya no informa la próxima facturación.
        const trialEnd = current.trial_ends_at && Date.parse(current.trial_ends_at) > now ? current.trial_ends_at : null;
        const next = newStatus === "cancelled" ? null : trialEnd ?? nextBillingIso(detail);
        const newPeriodEnd = next ?? currentPeriodEnd;

        if (newStatus !== currentStatus || newPeriodEnd !== currentPeriodEnd) {
          await service
            .from("subscriptions")
            .update({ status: newStatus, current_period_end: newPeriodEnd })
            .eq("id", current.id);
          currentStatus = newStatus;
          currentPeriodEnd = newPeriodEnd;
        }
      } catch {
        // PayPal may not be reachable; keep DB status
      }
    }

    // La vigente cobra: si quedó otra cobrando de un cambio de plan, darla
    // de baja para no cobrar dos veces.
    if (current && currentStatus === "active") {
      try {
        await cancelSupersededSubscriptions(service, business.id, current.id);
      } catch (err) {
        console.error("billing/sync: no se pudo limpiar el plan anterior", err);
      }
    }

    const stillInForce =
      current &&
      (currentStatus === "active" ||
        currentStatus === "past_due" ||
        (currentStatus === "cancelled" &&
          currentPeriodEnd !== null &&
          new Date(currentPeriodEnd).getTime() > Date.now()));

    return NextResponse.json({
      subscription: stillInForce
        ? {
            id: current.id,
            plan: current.plan,
            status: currentStatus,
            paypal_subscription_id: current.paypal_subscription_id,
            current_period_start: current.current_period_start ?? null,
            current_period_end: currentPeriodEnd,
            trial_ends_at: current.trial_ends_at ?? null,
            in_trial: Boolean(current.trial_ends_at && Date.parse(current.trial_ends_at) > now),
          }
        : null,
      pending: pending
        ? { id: pending.id, plan: pending.plan, created_at: pending.created_at ?? null, ready_to_activate: readyToActivate, signup_trial: pending.signup_trial === true }
        : null,
      business: { name: business.name },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error al consultar suscripción";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
