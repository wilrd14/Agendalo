"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSupabaseBrowser } from "@/lib/use-supabase-browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { SettingsSection, ProTag } from "@/components/settings/settings-section";
import { toast } from "sonner";
import { Save, CreditCard, Landmark, ShieldCheck } from "lucide-react";
import type { BusinessPlan } from "@/lib/plans";

export interface PaymentMethod {
  id: string;
  business_id: string;
  type: "paypal" | "transfer";
  is_enabled: boolean;
  bank_name: string | null;
  account_holder: string | null;
  account_number: string | null;
  transfer_notes: string | null;
  paypal_conversion_rate: number | null;
  /** Correo de la cuenta PayPal del negocio: ahí llegan los cobros. */
  paypal_email: string | null;
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const types: Array<{
  type: "paypal" | "transfer";
  title: string;
  description: string;
  icon: React.ReactNode;
}> = [
  {
    type: "paypal",
    title: "PayPal (online)",
    description:
      "Permite a tus clientes pagar en línea con PayPal. Requiere una cuenta PayPal verificada.",
    icon: <CreditCard className="h-5 w-5" />,
  },
  {
    type: "transfer",
    title: "Transferencia bancaria",
    description:
      "Los clientes pagan por transferencia. Configura los datos de tu cuenta para mostrarlos en la reserva.",
    icon: <Landmark className="h-5 w-5" />,
  },
];

export interface DepositSettings {
  deposit_required: boolean;
  deposit_type: "percentage" | "fixed";
  deposit_percentage: number;
  deposit_fixed_amount: number;
}

type TodayRate = { rate: number; date: string | null };

const RATE_REFRESH_MS = 15 * 60 * 1000;

/**
 * Tasa del Banco Central de hoy, refrescada sola: al montar, cada 15 minutos
 * y al volver a la pestaña. Si una consulta falla se queda la última buena.
 */
function useLiveUsdRate(initial: TodayRate | null): TodayRate | null {
  const [rate, setRate] = useState(initial);
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const res = await fetch("/api/rates/usd", { cache: "no-store" });
        if (!res.ok) return;
        const next = (await res.json()) as TodayRate;
        if (alive && Number(next.rate) > 0) setRate({ rate: Number(next.rate), date: next.date ?? null });
      } catch {
        // sin red: se queda la última tasa
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh();
    const id = window.setInterval(refresh, RATE_REFRESH_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return rate;
}

export default function PaymentMethodsManager({
  businessId,
  businessCurrency,
  initialMethods,
  plan,
  paypalAllowed = plan === "pro",
  todayRate = null,
  initialDeposit,
}: {
  businessId: string;
  businessCurrency: string;
  initialMethods: PaymentMethod[];
  plan: BusinessPlan;
  /**
   * Si el negocio puede cobrar con PayPal (getPayPalEligibility): plan Pro
   * vigente o prueba gratis. Si no, el interruptor aparece bloqueado.
   */
  paypalAllowed?: boolean;
  /** Tasa del Banco Central de hoy vía Divisa; null si no hubo respuesta. */
  todayRate?: TodayRate | null;
  initialDeposit: DepositSettings;
}) {
  const supabase = useSupabaseBrowser();
  const isPro = plan === "pro";
  // Always keep exactly one local entry per method type, even if the
  // business only ever had a row created for one of them in the DB (e.g. a
  // business that enabled PayPal before "transfer" existed as an option) —
  // otherwise toggling/editing a type with no existing row is a no-op,
  // since updateMethod only patches entries already present in state.
  const [methods, setMethods] = useState<PaymentMethod[]>(() =>
    types.map(({ type }) => {
      const existing = initialMethods.find((m) => m.type === type);
      return (
        existing ?? {
          id: "",
          business_id: businessId,
          type,
          // Sin fila en la BD el método arranca desactivado: activarlo es
          // una decisión explícita (antes PayPal se guardaba activo sin tasa).
          is_enabled: false,
          bank_name: null,
          account_holder: null,
          account_number: null,
          transfer_notes: null,
          paypal_conversion_rate: null,
          paypal_email: null,
        }
      );
    })
  );
  const [deposit, setDeposit] = useState<DepositSettings>(initialDeposit);
  const [loading, setLoading] = useState(false);
  const [rateError, setRateError] = useState(false);
  const [emailError, setEmailError] = useState(false);
  const liveRate = useLiveUsdRate(todayRate);

  const getMethod = (type: "paypal" | "transfer") =>
    methods.find((m) => m.type === type);

  const updateMethod = (type: "paypal" | "transfer", patch: Partial<PaymentMethod>) => {
    setMethods((prev) =>
      prev.map((m) => (m.type === type ? { ...m, ...patch } : m))
    );
  };

  const save = async () => {
    const paypalMethod = methods.find((m) => m.type === "paypal");
    const paypalOn = paypalAllowed && Boolean(paypalMethod?.is_enabled);
    const email = paypalMethod?.paypal_email?.trim() ?? "";
    if (paypalOn && !EMAIL_RE.test(email)) {
      setEmailError(true);
      toast.error("Escribe el correo de tu cuenta PayPal para cobrar en línea.");
      document.getElementById("pm-paypal-email")?.focus();
      return;
    }
    setEmailError(false);
    const ownRate = paypalMethod?.paypal_conversion_rate;
    // Vacío = usar la tasa del día; solo se exige una tasa propia si Divisa no respondió.
    const rateMissing = ownRate == null ? !liveRate : !(Number(ownRate) > 0);
    if (paypalOn && rateMissing) {
      setRateError(true);
      toast.error("Indica una tasa de conversión mayor que 0 para activar PayPal.");
      document.getElementById("pm-rate")?.focus();
      return;
    }
    setRateError(false);

    setLoading(true);
    try {
      for (const method of methods) {
        const { error } = await supabase.from("business_payment_methods").upsert(
          {
            business_id: businessId,
            type: method.type,
            // PayPal solo queda activo si el plan lo permite.
            is_enabled: method.type === "paypal" ? paypalOn : method.is_enabled,
            bank_name: method.bank_name || null,
            account_holder: method.account_holder || null,
            account_number: method.account_number || null,
            transfer_notes: method.transfer_notes || null,
            paypal_conversion_rate: method.paypal_conversion_rate || null,
            paypal_email: method.paypal_email?.trim() || null,
          },
          { onConflict: "business_id,type" }
        );
        if (error) throw error;
      }

      if (isPro) {
        // A-2: written through a server route that validates plan + value
        // ranges (1-100% / >= 0) instead of a direct client update, which
        // only enforced ownership via RLS.
        const res = await fetch("/api/settings/deposit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deposit_required: deposit.deposit_required,
            deposit_type: deposit.deposit_type,
            deposit_percentage: deposit.deposit_percentage,
            deposit_fixed_amount: deposit.deposit_fixed_amount,
          }),
        });
        const depositResult = await res.json();
        if (!res.ok) {
          throw new Error(depositResult.error ?? "Error al guardar la configuración de depósito");
        }
      }

      toast.success("Métodos de pago guardados");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al guardar métodos de pago";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const transfer = getMethod("transfer");
  const paypal = getMethod("paypal");

  return (
    <SettingsSection
      id="payment-methods"
      title="Métodos de pago"
      description="Configura cómo deseas recibir los pagos de tus clientes."
    >
      <ul className="-my-1 divide-y divide-border">
        {types.map(({ type, title, description, icon }) => {
          const method = getMethod(type);
          const locked = type === "paypal" && !paypalAllowed;
          const enabled = !locked && (method?.is_enabled ?? false);
          return (
            <li key={type} className="flex items-start justify-between gap-4 py-4 first:pt-1">
              <div className="flex min-w-0 items-start gap-3">
                <span aria-hidden="true" className="mt-0.5 text-muted-foreground">
                  {icon}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p id={`pm-${type}-title`} className="font-semibold text-foreground">{title}</p>
                    {locked && <ProTag />}
                  </div>
                  <p id={`pm-${type}-desc`} className="text-sm text-muted-foreground">{description}</p>
                  {locked && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      El cobro online con PayPal es una función del plan Pro.{" "}
                      <Link href="/billing" className="font-semibold text-foreground underline">
                        Ver en Facturación
                      </Link>
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-labelledby={`pm-${type}-title`}
                aria-describedby={`pm-${type}-desc`}
                disabled={locked}
                onClick={() =>
                  updateMethod(type, { is_enabled: !(method?.is_enabled ?? false) })
                }
                className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  enabled ? "border-foreground bg-primary" : "border-input bg-tone-2"
                }`}
              >
                <span
                  className={`inline-block size-4 transition-transform ${
                    enabled ? "translate-x-[23px] bg-foreground" : "translate-x-[3px] bg-card"
                  }`}
                />
              </button>
            </li>
          );
        })}
      </ul>

      {paypalAllowed && paypal?.is_enabled && (
        <div className="space-y-3 border-t border-border pt-5">
          <h3 className="font-semibold text-foreground">Tu cuenta PayPal</h3>
          <p id="pm-paypal-email-hint" className="max-w-[62ch] text-sm text-muted-foreground">
            Los pagos de tus clientes llegan directo a esta cuenta. Usa el correo
            con el que entras a PayPal; debe ser una cuenta verificada.
          </p>
          <div className="max-w-sm space-y-2">
            <Label htmlFor="pm-paypal-email">Correo de PayPal</Label>
            <Input
              id="pm-paypal-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              aria-describedby={emailError ? "pm-paypal-email-hint pm-paypal-email-error" : "pm-paypal-email-hint"}
              aria-invalid={emailError || undefined}
              value={paypal.paypal_email ?? ""}
              placeholder="tu-negocio@correo.com"
              onChange={(e) => {
                setEmailError(false);
                updateMethod("paypal", { paypal_email: e.target.value || null });
              }}
            />
            {emailError && (
              <p id="pm-paypal-email-error" className="text-sm text-destructive">
                Escribe un correo válido de PayPal.
              </p>
            )}
          </div>
        </div>
      )}

      {paypalAllowed && paypal?.is_enabled && (
        <div className="space-y-3 border-t border-border pt-5">
          <h3 className="font-semibold text-foreground">
            Conversión de moneda para PayPal
          </h3>
          <p id="pm-rate-hint" className="max-w-[62ch] text-sm text-muted-foreground">
            PayPal no admite {businessCurrency}, así que los pagos online se
            cobran en USD.{" "}
            {liveRate ? (
              <>
                Si dejas la tasa vacía se usa la del Banco Central de hoy:{" "}
                <span className="font-semibold text-foreground tabular">
                  RD${liveRate.rate.toFixed(2)} por US$1
                </span>
                . Tasa vía{" "}
                <a href="https://divisa.do" target="_blank" rel="noopener noreferrer" className="underline">
                  Divisa
                </a>
                .
              </>
            ) : (
              <>Indica cuántos {businessCurrency} equivalen a 1 USD para calcular el monto a cobrar.</>
            )}
          </p>
          <div className="max-w-xs space-y-2">
            <Label htmlFor="pm-rate">Tasa (DOP por USD)</Label>
            <Input
              id="pm-rate"
              type="number"
              inputMode="decimal"
              min={0.01}
              step="0.01"
              required={!liveRate}
              className="tabular"
              aria-describedby={rateError ? "pm-rate-hint pm-rate-error" : "pm-rate-hint"}
              aria-invalid={rateError || undefined}
              value={paypal.paypal_conversion_rate ?? ""}
              placeholder={liveRate ? `Automática: ${liveRate.rate.toFixed(2)}` : "Ej: 60"}
              onChange={(e) => {
                setRateError(false);
                updateMethod("paypal", {
                  paypal_conversion_rate:
                    e.target.value === ""
                      ? null
                      : Number(e.target.value),
                });
              }}
            />
            {rateError && (
              <p id="pm-rate-error" className="text-sm text-destructive">
                PayPal necesita una tasa mayor que 0.
              </p>
            )}
          </div>
        </div>
      )}

      {transfer?.is_enabled && (
        <div className="space-y-4 border-t border-border pt-5">
          <div>
            <h3 className="font-semibold text-foreground">
              Datos bancarios para transferencia
            </h3>
            <p className="text-sm text-muted-foreground">
              Se muestran a tu cliente al reservar.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="pm-bank">Nombre del banco</Label>
              <Input
                id="pm-bank"
                value={transfer.bank_name ?? ""}
                placeholder="Ej: Banco Popular"
                onChange={(e) =>
                  updateMethod("transfer", { bank_name: e.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pm-holder">Titular de la cuenta</Label>
              <Input
                id="pm-holder"
                value={transfer.account_holder ?? ""}
                placeholder="Nombre y apellido"
                onChange={(e) =>
                  updateMethod("transfer", { account_holder: e.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pm-number">Número de cuenta</Label>
              <Input
                id="pm-number"
                value={transfer.account_number ?? ""}
                placeholder="Cuenta o IBAN"
                className="tabular"
                onChange={(e) =>
                  updateMethod("transfer", { account_number: e.target.value })
                }
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="pm-notes">Instrucciones (opcional)</Label>
            <Textarea
              id="pm-notes"
              value={transfer.transfer_notes ?? ""}
              placeholder="Ej: Envía el comprobante por WhatsApp al 809-000-0000"
              onChange={(e) =>
                updateMethod("transfer", { transfer_notes: e.target.value })
              }
              rows={2}
            />
          </div>
        </div>
      )}

      <div className="space-y-4 border-t border-border pt-5">
        <div className="flex items-start gap-3">
          <ShieldCheck aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold text-foreground">
                Depósito para garantizar citas
              </h3>
              {!isPro && <ProTag />}
            </div>
            <p className="text-sm text-muted-foreground">
              Exige un depósito online por PayPal antes de confirmar la
              cita, para reducir inasistencias.
            </p>
            {!isPro && (
              <p className="text-sm text-muted-foreground">
                El depósito para garantizar citas es una función del plan Pro.{" "}
                <Link href="/billing" className="font-semibold text-foreground underline">
                  Ver en Facturación
                </Link>
              </p>
            )}
          </div>
        </div>

        <div className="space-y-4 sm:pl-8" aria-disabled={!isPro || undefined}>
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="deposit-toggle">Requerir depósito</Label>
              <p id="deposit-toggle-hint" className="mt-1 text-sm text-muted-foreground">
                Solo aplica si PayPal está habilitado arriba; si no, la cita
                se confirma de forma manual como hoy.
              </p>
            </div>
            <Switch
              id="deposit-toggle"
              aria-describedby="deposit-toggle-hint"
              checked={deposit.deposit_required}
              onCheckedChange={(checked) =>
                setDeposit((prev) => ({ ...prev, deposit_required: checked }))
              }
              disabled={!isPro}
            />
          </div>

          {deposit.deposit_required && (
            <div className="grid max-w-lg grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="deposit-type">Tipo de depósito</Label>
                <select
                  id="deposit-type"
                  className="flex h-10 w-full border border-input bg-card px-3 text-sm text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                  value={deposit.deposit_type}
                  disabled={!isPro}
                  onChange={(e) =>
                    setDeposit((prev) => ({
                      ...prev,
                      deposit_type: e.target.value as "percentage" | "fixed",
                    }))
                  }
                >
                  <option value="percentage">Porcentaje del servicio</option>
                  <option value="fixed">Monto fijo</option>
                </select>
              </div>
              <div className="space-y-2">
                {deposit.deposit_type === "percentage" ? (
                  <>
                    <Label htmlFor="deposit-percentage">Porcentaje (%)</Label>
                    <Input
                      id="deposit-percentage"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={100}
                      step="1"
                      className="tabular"
                      value={deposit.deposit_percentage}
                      disabled={!isPro}
                      onChange={(e) =>
                        setDeposit((prev) => ({
                          ...prev,
                          deposit_percentage: Number(e.target.value) || 0,
                        }))
                      }
                    />
                  </>
                ) : (
                  <>
                    <Label htmlFor="deposit-fixed">
                      Monto fijo ({businessCurrency})
                    </Label>
                    <Input
                      id="deposit-fixed"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.01"
                      className="tabular"
                      value={deposit.deposit_fixed_amount}
                      disabled={!isPro}
                      onChange={(e) =>
                        setDeposit((prev) => ({
                          ...prev,
                          deposit_fixed_amount: Number(e.target.value) || 0,
                        }))
                      }
                    />
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-border pt-5">
        <Button onClick={save} disabled={loading}>
          <Save className="h-4 w-4" />
          {loading ? "Guardando..." : "Guardar métodos de pago"}
        </Button>
      </div>
    </SettingsSection>
  );
}
