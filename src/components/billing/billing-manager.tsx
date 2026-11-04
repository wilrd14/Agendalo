"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Check, Loader2, CreditCard, CheckCircle2 } from "lucide-react";
import { format } from "date-fns";
import { es } from "date-fns/locale";

type Plan = "basic" | "pro";

interface Subscription {
  id: string | null;
  plan: Plan | null;
  status: string | null;
  paypal_subscription_id: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
}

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
      "1 empleado (tú)",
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

export default function BillingManager() {
  const searchParams = useSearchParams();
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [starting, setStarting] = useState<Plan | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadSubscription = useCallback(() => {
    return fetch("/api/billing/sync", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        setSubscription(data.subscription);
      })
      .catch(() => {});
  }, []);

  // On mount + when returning from PayPal with a subscription id
  useEffect(() => {
    const subscriptionId = searchParams.get("subscription_id");
    if (searchParams.get("success") && subscriptionId) {
      toast.success("Suscripción activada correctamente");
      window.history.replaceState({}, "", "/billing");
    } else if (searchParams.get("canceled")) {
      toast.info("Se canceló el proceso de suscripción");
      window.history.replaceState({}, "", "/billing");
    }
    loadSubscription();
  }, [searchParams, loadSubscription]);

  const startSubscription = async (plan: Plan) => {
    setStarting(plan);
    try {
      const res = await fetch("/api/billing/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error al iniciar suscripción");

      if (data.approveUrl) {
        // Redirect to PayPal approval
        window.location.assign(data.approveUrl as string);
        return;
      }
      toast.error("No se obtuvo la URL de aprobación");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al iniciar suscripción";
      toast.error(message);
    } finally {
      setStarting(null);
    }
  };

  const cancelSubscription = async () => {
    if (!confirm("¿Seguro que deseas cancelar tu suscripción?")) return;
    setCancelling(true);
    try {
      const res = await fetch("/api/billing/cancel", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error al cancelar");
      toast.success("Suscripción cancelada");
      loadSubscription();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al cancelar";
      toast.error(message);
    } finally {
      setCancelling(false);
    }
  };

  const activePlan = subscription?.plan;
  const isActive =
    subscription?.status === "active" || subscription?.status === "past_due";
  const status = statusLabel[subscription?.status ?? ""];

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
                Plan {activePlan === "pro" ? "Pro" : "Basic"}
              </h2>
              <span className={`inline-flex items-center gap-1.5 text-sm font-medium ${status?.text ?? "text-foreground"}`}>
                <span aria-hidden="true" className={`size-2 flex-none ${status?.dot ?? "bg-muted-foreground"}`} />
                {status?.label ?? subscription.status}
              </span>
            </div>
            {isActive && subscription.current_period_end && (
              <p className="text-sm text-muted-foreground">
                Renueva el{" "}
                <strong className="marker font-semibold tabular">
                  {format(
                    new Date(subscription.current_period_end),
                    "d 'de' MMMM, yyyy",
                    { locale: es }
                  )}
                </strong>
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              Gestionado por PayPal ·{" "}
              <span className="font-mono text-xs break-all">{subscription.paypal_subscription_id}</span>
            </p>
          </div>
          {isActive && (
            <Button
              variant="outline"
              className="self-start border-destructive text-destructive hover:bg-destructive hover:text-paper md:self-center"
              onClick={cancelSubscription}
              disabled={cancelling}
            >
              {cancelling ? "Cancelando..." : "Cancelar suscripción"}
            </Button>
          )}
        </section>
      )}

      {/* Planes */}
      <section aria-labelledby="plans-title">
        <h2 id="plans-title" className="mb-4 text-lg font-bold text-foreground">
          {isActive ? "Cambiar de plan" : "Elige tu plan"}
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {plans.map((plan) => {
            const isCurrent = activePlan === plan.id && isActive;
            return (
              <article
                key={plan.id}
                aria-labelledby={`plan-${plan.id}-name`}
                className={`flex flex-col bg-card p-5 sm:p-6 ${
                  plan.id === "pro" ? "border-2 border-foreground" : "border border-border"
                }`}
              >
                <div className="flex items-baseline justify-between gap-3">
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
                  {isCurrent ? (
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
                      {isActive ? `Cambiar a ${plan.name}` : `Empezar con ${plan.name}`}
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
        <p className="mt-6 max-w-[70ch] text-sm text-muted-foreground">
          Los pagos se procesan de forma segura a través de PayPal, en dólares. Al
          suscribirte aceptas los términos de la facturación recurrente mensual.
        </p>
      </section>
    </div>
  );
}
