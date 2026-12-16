"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { Check, Loader2, CreditCard, CheckCircle2, Clock } from "lucide-react";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { payWithPaddle } from "@/lib/paddle-client";

type Plan = "basic" | "pro";
type Provider = "paddle" | "paypal";

interface Subscription {
  id: string | null;
  plan: Plan | null;
  status: string | null;
  provider?: Provider | null;
  paypal_subscription_id: string | null;
  paddle_subscription_id?: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  trial_ends_at?: string | null;
  in_trial?: boolean;
  /** Enlace de Paddle para cambiar la tarjeta cuando un cobro falló. */
  update_payment_url?: string | null;
}

/** Cambio de plan iniciado pero sin aprobar en PayPal o sin pagar en Paddle. */
interface PendingChange {
  id: string;
  plan: Plan | null;
  created_at: string | null;
  ready_to_activate?: boolean;
  signup_trial?: boolean;
  provider?: Provider;
}

/** Lo que el servidor propone antes de cambiar en sitio una suscripción de Paddle. */
interface PlanChangeOffer {
  kind: "change" | "trial_change" | "reactivate";
  plan: Plan;
  from: Plan | null;
  preview: { action: "charge" | "credit" | "none"; amount: string | null; currency: string | null };
  nextBilledAt: string | null;
}

const providerName = (provider: Provider | null | undefined) =>
  provider === "paddle" ? "Paddle" : "PayPal";

/** Monto de Paddle (string en centavos) con su moneda. */
const money = (amount: string | null, currency: string | null) => {
  const value = Number(amount);
  if (!amount || !Number.isFinite(value)) return null;
  return new Intl.NumberFormat("es-DO", { style: "currency", currency: currency || "USD" }).format(value / 100);
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const planName = (plan: Plan | null | undefined) => (plan === "pro" ? "Pro" : "Basic");

const longDate = (iso: string) =>
  format(new Date(iso), "d 'de' MMMM, yyyy", { locale: es });

const plans: {
  id: Plan;
  name: string;
  /** Monto que PayPal cobra cada mes (los planes de PayPal están en USD). */
  usdPrice: string;
  /** Precio de referencia en pesos dominicanos. */
  dopPrice: string;
  tagline: string;
  features: string[];
}[] = [
  {
    id: "basic",
    name: "Basic",
    usdPrice: "US$85",
    dopPrice: "RD$5,000",
    tagline: "Para negocios que empiezan",
    features: [
      "1 empleado",
      "Página pública de reservas",
      "Servicios, horarios y citas",
      "Confirmaciones y recordatorios por email",
      "Cobro por transferencia bancaria",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    usdPrice: "US$170",
    dopPrice: "RD$10,000",
    tagline: "Para negocios en crecimiento",
    features: [
      "Todo lo de Basic",
      "Hasta 5 empleados con horarios propios",
      "Cobro online con PayPal",
      "Depósitos para garantizar citas",
      "Reportes de pagos en CSV y PDF",
    ],
  },
];

const statusLabel: Record<string, { label: string; dot: string; text: string }> = {
  active: { label: "Activa", dot: "bg-foreground", text: "text-foreground" },
  approval_pending: {
    label: "Pendiente de aprobación",
    dot: "border-2 border-foreground bg-transparent",
    text: "text-foreground",
  },
  cancelled: { label: "Cancelada", dot: "bg-muted-foreground/50", text: "text-muted-foreground" },
  past_due: { label: "Pago pendiente", dot: "bg-destructive", text: "text-destructive" },
  expired: { label: "Expirada", dot: "bg-muted-foreground/50", text: "text-muted-foreground" },
};

export default function BillingManager({ preferredPlan = null }: { preferredPlan?: Plan | null }) {
  const searchParams = useSearchParams();
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [starting, setStarting] = useState<Plan | null>(null);
  const [pending, setPending] = useState<PendingChange | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [activating, setActivating] = useState(false);
  const [checkoutProvider, setCheckoutProvider] = useState<Provider>("paypal");
  const [offer, setOffer] = useState<PlanChangeOffer | null>(null);
  const [applying, setApplying] = useState(false);
  const trialEnd = subscription?.trial_ends_at ?? null;
  const inTrial = subscription?.in_trial === true;

  const loadSubscription = useCallback(() => {
    return fetch("/api/billing/sync", { method: "POST", cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        setSubscription(data.subscription ?? null);
        setPending(data.pending ?? null);
        if (data.checkout_provider === "paddle" || data.checkout_provider === "paypal") {
          setCheckoutProvider(data.checkout_provider);
        }
      })
      .catch(() => {});
  }, []);

  // On mount + when returning from PayPal with a subscription id
  useEffect(() => {
    const subscriptionId = searchParams.get("subscription_id");
    if (searchParams.get("success") && subscriptionId) {
      toast.info("Si PayPal aprobó tu solicitud, confirma la activación en Facturación.");
      window.history.replaceState({}, "", "/billing");
    } else if (searchParams.get("canceled")) {
      toast.info("Se canceló el proceso de suscripción");
      window.history.replaceState({}, "", "/billing");
    }
    loadSubscription();
  }, [searchParams, loadSubscription]);

  const activateSubscription = async (subscriptionId: string) => {
    setActivating(true);
    try {
      const res = await fetch("/api/billing/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscriptionId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "No se pudo verificar la activación.");
      await loadSubscription();
      if (data.active) toast.success("Suscripción activada correctamente");
      else toast.info("PayPal aún está confirmando la activación.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo verificar la activación.");
    } finally {
      setActivating(false);
    }
  };

  /**
   * Tras pagar en Paddle, el servidor confirma la transacción con Paddle
   * (no se fía del navegador). Paddle tarda unos segundos en crear la
   * suscripción, así que se reintenta un rato antes de dejarlo a la página.
   */
  const confirmPaddleCheckout = async (subscriptionId: string) => {
    for (let i = 0; i < 15; i++) {
      const res = await fetch("/api/billing/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscriptionId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.active) return true;
      if (!res.ok && res.status !== 502) throw new Error(data.error || "No se pudo confirmar el pago.");
      await sleep(2000);
    }
    return false;
  };

  const startSubscription = async (plan: Plan, confirm = false) => {
    setStarting(plan);
    try {
      const res = await fetch("/api/billing/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, confirm }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.refresh) await loadSubscription();
        throw new Error(data.error || "Error al iniciar suscripción");
      }

      if (data.approveUrl) {
        // Redirect to PayPal approval
        window.location.assign(data.approveUrl as string);
        return;
      }
      if (data.confirm) {
        // Cambio en sitio en Paddle: se muestra qué pasará antes de aplicarlo.
        setOffer(data.confirm as PlanChangeOffer);
        return;
      }
      if (data.changed) {
        setOffer(null);
        await loadSubscription();
        toast.success(
          data.kind === "reactivate"
            ? `Tu plan ${planName(data.plan)} sigue activo`
            : `Cambiaste al plan ${planName(data.plan)}`
        );
        return;
      }
      if (data.transactionId && data.subscriptionId) {
        const paid = await payWithPaddle(data.transactionId as string, data.email ?? undefined);
        if (!paid) {
          await loadSubscription();
          toast.info("No se completó el pago. Puedes retomarlo cuando quieras.");
          return;
        }
        const active = await confirmPaddleCheckout(data.subscriptionId as string);
        await loadSubscription();
        if (active) toast.success(`Plan ${planName(plan)} activado`);
        else toast.info("Recibimos tu pago. Paddle aún lo está confirmando; esta página se actualizará al volver a abrirla.");
        return;
      }
      toast.error("No se pudo iniciar el pago");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al iniciar suscripción";
      toast.error(message);
    } finally {
      setStarting(null);
    }
  };

  // Antes se usaba window.confirm: el diálogo nativo bloquea la página (y en
  // pruebas automatizadas se descarta solo), y el toast salía mientras la
  // petición a PayPal (varios segundos) y el refresco aún corrían. Ahora el
  // Dialog queda abierto con «Cancelando…» hasta tener la respuesta, se
  // refresca la tarjeta y recién entonces se cierra y se lanza el toast.
  const cancelSubscription = async () => {
    setCancelling(true);
    try {
      const res = await fetch("/api/billing/cancel", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Error al cancelar");
      await loadSubscription();
      setConfirmOpen(false);
      toast.success("Suscripción cancelada", {
        description: inTrial ? "Conservas tu prueba hasta su fecha de fin. No se hará el primer cobro." : "Conservas tu plan hasta el fin del periodo pagado.",
        duration: 8000,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al cancelar";
      toast.error(message);
    } finally {
      setCancelling(false);
    }
  };

  const discardPending = async () => {
    setDiscarding(true);
    try {
      const res = await fetch("/api/billing/discard", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Error al descartar el cambio");
      await loadSubscription();
      if (data.activated) toast.success("Tu pago ya se había confirmado: el plan quedó activo");
      else toast.success("Cambio de plan descartado");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error al descartar el cambio");
    } finally {
      setDiscarding(false);
    }
  };

  const activePlan = subscription?.plan ?? null;
  /** La suscripción cobra (no está cancelada). */
  const isBilling =
    subscription?.status === "active" || subscription?.status === "past_due";
  const isCancelled = subscription?.status === "cancelled";
  /** Hay un plan vigente (aunque esté cancelado con periodo pagado). */
  const hasPlan = Boolean(subscription && activePlan);
  const status = statusLabel[subscription?.status ?? ""];
  const provider = subscription?.provider ?? (subscription?.paddle_subscription_id ? "paddle" : "paypal");
  const providerId = provider === "paddle" ? subscription?.paddle_subscription_id : subscription?.paypal_subscription_id;
  const pendingIsPaddle = pending?.provider === "paddle";

  const applyOffer = async () => {
    if (!offer) return;
    setApplying(true);
    try {
      await startSubscription(offer.plan, true);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="space-y-10">
      {/* Plan actual */}
      {activePlan && subscription && (
        <section
          aria-labelledby="current-plan-title"
          className="flex flex-col gap-4 border-y border-foreground bg-card px-4 py-5 md:flex-row md:items-center md:justify-between"
        >
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <h2 id="current-plan-title" className="font-display text-4xl">
                Plan {planName(activePlan)}
              </h2>
              <span className={`inline-flex items-center gap-1.5 text-sm font-medium ${status?.text ?? "text-foreground"}`}>
                <span aria-hidden="true" className={`size-2 flex-none ${status?.dot ?? "bg-muted-foreground"}`} />
                {status?.label ?? subscription.status}
              </span>
            </div>
            {isBilling && subscription.current_period_end && (
              <p className="text-sm text-muted-foreground">
                Renueva el{" "}
                <strong className="marker font-semibold tabular">
                  {longDate(subscription.current_period_end)}
                </strong>
              </p>
            )}
            {isCancelled && subscription.current_period_end && (
              <p className="text-sm text-muted-foreground">
                Cancelada · tienes {planName(activePlan)} hasta el{" "}
                <strong className="marker font-semibold tabular">
                  {longDate(subscription.current_period_end)}
                </strong>
                . Después tu negocio queda sin plan.
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              Gestionado por {providerName(provider)}
              {providerId && (
                <>
                  {" · "}
                  <span className="font-mono text-xs break-all">{providerId}</span>
                </>
              )}
            </p>
            {subscription.status === "past_due" && subscription.update_payment_url && (
              <p className="text-sm">
                <a
                  className="font-semibold underline underline-offset-4"
                  href={subscription.update_payment_url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Actualizar método de pago en Paddle
                </a>
              </p>
            )}
          </div>
          {isBilling && (
            <Button
              variant="outline"
              className="self-start border-destructive text-destructive hover:bg-destructive hover:text-paper md:self-center"
              onClick={() => setConfirmOpen(true)}
              disabled={cancelling}
            >
              Cancelar suscripción
            </Button>
          )}
        </section>
      )}

      {inTrial && trialEnd && (
        <section className="border-l-4 border-primary bg-tone-1 px-4 py-4" aria-label="Prueba gratuita">
          <p className="font-semibold">Prueba gratuita hasta el {longDate(trialEnd)}</p>
          <p className="text-sm text-muted-foreground">
            {subscription?.status === "cancelled"
              ? "Renovación cancelada. Conservarás el acceso hasta el fin de la prueba, sin cargo."
              : `Primer cobro: ${new Intl.DateTimeFormat("es-DO", { dateStyle: "long", timeStyle: "short", timeZone: "America/Santo_Domingo" }).format(new Date(trialEnd))} (hora de Santo Domingo). Puedes cancelar antes desde aquí.`}
          </p>
        </section>
      )}

      {/* Cambio de plan iniciado y no aprobado en PayPal */}
      {pending?.plan && (
        <section
          aria-labelledby="pending-change-title"
          className="flex flex-col gap-4 border-l-4 border-foreground bg-tone-1 px-4 py-4 md:flex-row md:items-center md:justify-between"
        >
          <div className="flex items-start gap-3">
            <Clock aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="space-y-1">
              <h2 id="pending-change-title" className="font-semibold text-foreground">
                {pendingIsPaddle
                  ? `Pago del plan ${planName(pending.plan)} sin completar`
                  : pending.ready_to_activate
                  ? `Plan ${planName(pending.plan)} listo para activar`
                  : hasPlan
                    ? `Cambio a ${planName(pending.plan)} pendiente de aprobación`
                    : `Plan ${planName(pending.plan)} pendiente de aprobación`}
              </h2>
              <p className="text-sm text-muted-foreground">
                {pendingIsPaddle
                  ? "No se completó el pago en Paddle. Tu plan actual no cambia hasta que pagues."
                  : pending.ready_to_activate
                  ? pending.signup_trial
                    ? "PayPal aprobó tu solicitud. Inicia la prueba sin cargo hoy y cancela antes del primer cobro si no quieres continuar."
                    : "PayPal aprobó tu solicitud. Confirma la activación para iniciar el cobro del plan."
                  : "Tu solicitud todavía no está activada."}{" "}
                Caduca a las 24 horas.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              onClick={() => pending.ready_to_activate
                ? activateSubscription(pending.id)
                : pending.plan && startSubscription(pending.plan)}
              disabled={starting !== null || discarding || activating}
            >
              {starting === pending.plan || activating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CreditCard className="h-4 w-4" />
              )}
              {pendingIsPaddle
                ? "Retomar el pago"
                : pending.ready_to_activate ? (pending.signup_trial ? "Iniciar prueba gratuita" : "Activar y empezar a pagar") : "Retomar en PayPal"}
            </Button>
            {!pending.signup_trial && <Button
              variant="outline"
              onClick={discardPending}
              disabled={starting !== null || discarding || activating}
            >
              {discarding ? "Descartando..." : "Descartar"}
            </Button>}
          </div>
        </section>
      )}

      {/* Planes */}
      <section aria-labelledby="plans-title">
        <h2 id="plans-title" className="mb-4 text-lg font-bold text-foreground">
          {hasPlan ? "Cambiar de plan" : "Elige tu plan"}
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {plans.map((plan) => {
            const isCurrent = activePlan === plan.id && hasPlan;
            return (
              <article
                key={plan.id}
                aria-labelledby={`plan-${plan.id}-name`}
                className={`flex flex-col bg-card p-5 sm:p-6 ${
                  plan.id === "pro" ? "border-2 border-foreground" : "border border-border"
                }`}
              >
                <div className="flex items-baseline justify-between gap-3">
                  {!hasPlan && preferredPlan === plan.id && (
                    <p className="mb-2 text-xs font-semibold text-primary">Elegido durante el registro</p>
                  )}
                  <h3 id={`plan-${plan.id}-name`} className="text-xl font-bold">
                    {plan.name}
                  </h3>
                  {isCurrent && (
                    <span className="text-sm font-medium text-foreground">Tu plan actual</span>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">{plan.tagline}</p>

                <p className="mt-6 flex items-baseline gap-2">
                  <span className="font-display text-6xl tabular sm:text-7xl">{plan.dopPrice}</span>
                  <span className="text-muted-foreground">/ mes</span>
                </p>
                <p className="mt-2 text-sm text-muted-foreground">
                  Se cobra <span className="font-semibold text-foreground tabular">{plan.usdPrice}</span> al mes por PayPal.
                </p>

                <ul className="mt-6 mb-8 space-y-2.5 border-t border-border pt-5">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2.5 text-sm text-foreground">
                      <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.5} />
                      {feature}
                    </li>
                  ))}
                </ul>

                <div className="mt-auto">
                  {isCurrent && isBilling ? (
                    <Button disabled variant="secondary" className="w-full">
                      <CheckCircle2 className="h-4 w-4" /> Tu plan actual
                    </Button>
                  ) : (
                    <Button
                      className="w-full"
                      variant={plan.id === "pro" ? "default" : "outline"}
                      size="lg"
                      onClick={() => startSubscription(plan.id)}
                      disabled={starting !== null}
                    >
                      {starting === plan.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CreditCard className="h-4 w-4" />
                      )}
                      {isCurrent
                        ? `Reactivar ${plan.name}`
                        : hasPlan
                          ? `Cambiar a ${plan.name}`
                          : `Empezar con ${plan.name}`}
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
        <p className="mt-6 max-w-[70ch] text-sm text-muted-foreground">
          {checkoutProvider === "paddle"
            ? "Los pagos se procesan de forma segura a través de Paddle, en dólares, con tarjeta u otros métodos que Paddle ofrezca en tu país. Paddle figura como vendedor en tu estado de cuenta. "
            : "Los pagos se procesan de forma segura a través de PayPal, en dólares. "}
          Al suscribirte aceptas los términos de la facturación recurrente mensual.
        </p>
      </section>

      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!cancelling) setConfirmOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-md" showCloseButton={!cancelling}>
          <DialogHeader>
            <DialogTitle className="font-display text-3xl">
              ¿Cancelar tu suscripción?
            </DialogTitle>
            <DialogDescription>
              {providerName(provider)} deja de cobrarte. Conservas el plan {planName(activePlan)}
              {subscription?.current_period_end
                ? ` hasta el ${longDate(subscription.current_period_end)}`
                : " hasta el fin del periodo pagado"}
              ; después tu negocio queda sin plan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setConfirmOpen(false)}
              disabled={cancelling}
            >
              Mantener plan
            </Button>
            <Button
              variant="outline"
              className="border-destructive text-destructive hover:bg-destructive hover:text-paper"
              onClick={cancelSubscription}
              disabled={cancelling}
            >
              {cancelling && <Loader2 className="h-4 w-4 animate-spin" />}
              {cancelling ? "Cancelando..." : "Sí, cancelar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={offer !== null}
        onOpenChange={(open) => {
          if (!applying && !open) setOffer(null);
        }}
      >
        <DialogContent className="sm:max-w-md" showCloseButton={!applying}>
          {offer && (
            <>
              <DialogHeader>
                <DialogTitle className="font-display text-3xl">
                  {offer.kind === "reactivate"
                    ? `¿Mantener el plan ${planName(offer.plan)}?`
                    : `¿Cambiar al plan ${planName(offer.plan)}?`}
                </DialogTitle>
                <DialogDescription>
                  {offer.kind === "reactivate"
                    ? `Se quita la cancelación y Paddle vuelve a cobrar ${plans.find((p) => p.id === offer.plan)?.usdPrice ?? ""} al mes${
                        subscription?.current_period_end ? ` desde el ${longDate(subscription.current_period_end)}` : ""
                      }, como antes.`
                    : offer.kind === "trial_change"
                      ? `Sigues en la prueba gratuita y hoy no se cobra nada. El primer cobro${
                          offer.nextBilledAt ? `, el ${longDate(offer.nextBilledAt)},` : ""
                        } será del plan ${planName(offer.plan)}: ${plans.find((p) => p.id === offer.plan)?.usdPrice ?? ""} al mes.`
                      : offer.preview.action === "charge" && money(offer.preview.amount, offer.preview.currency)
                        ? `Paddle cobrará hoy ${money(offer.preview.amount, offer.preview.currency)} con tu método de pago guardado: la diferencia prorrateada por los días que quedan del mes. Desde la próxima renovación pagarás ${plans.find((p) => p.id === offer.plan)?.usdPrice ?? ""} al mes.`
                        : offer.preview.action === "credit" && money(offer.preview.amount, offer.preview.currency)
                          ? `Paddle te dejará un crédito de ${money(offer.preview.amount, offer.preview.currency)} por los días que quedan del mes, que se descuenta de tus próximos cobros. Desde la próxima renovación pagarás ${plans.find((p) => p.id === offer.plan)?.usdPrice ?? ""} al mes.`
                          : `El cambio se aplica ahora. Desde la próxima renovación pagarás ${plans.find((p) => p.id === offer.plan)?.usdPrice ?? ""} al mes.`}
                  {" "}Si en tu país aplica impuesto, Paddle lo suma.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setOffer(null)} disabled={applying}>
                  Volver
                </Button>
                <Button onClick={applyOffer} disabled={applying}>
                  {applying && <Loader2 className="h-4 w-4 animate-spin" />}
                  {applying ? "Aplicando..." : offer.kind === "reactivate" ? "Mantener plan" : "Confirmar cambio"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
