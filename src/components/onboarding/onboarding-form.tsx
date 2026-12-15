"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TimeSelect } from "@/components/availability/time-select";
import { EMPLOYEE_LIMITS, PLAN_NAMES } from "@/lib/plans";
import {
  businessInput, employeeInput, hoursInput, onboardingInput, paypalEmailInput,
  serviceInput, transferInput, type OnboardingInput,
} from "@/lib/onboarding";
import { SITE_HOST } from "@/lib/utils";
import { payWithPaddle } from "@/lib/paddle-client";

const DAYS = [
  [1, "Lunes"], [2, "Martes"], [3, "Miércoles"], [4, "Jueves"], [5, "Viernes"],
  [6, "Sábado"], [0, "Domingo"],
] as const;
const labels = {
  plan: "Plan", business: "Negocio", employees: "Empleados", services: "Servicios",
  paypal: "PayPal", transfer: "Transferencia",
};
type Step = keyof typeof labels;
const slugify = (name: string) => name.toLowerCase().normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)+/g, "");

export default function OnboardingForm({ ownerName }: { ownerName: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("plan");
  const [plan, setPlan] = useState<OnboardingInput["plan"] | null>(null);
  const [business, setBusiness] = useState({ name: "", slug: "", phone: "", description: "", address: "" });
  const [customSlug, setCustomSlug] = useState(false);
  const [days, setDays] = useState(DAYS.map(([day]) => ({ day, active: false, start: "09:00", end: "18:00" })));
  const [employees, setEmployees] = useState([{ id: 0, name: ownerName, specialty: "" }]);
  const [services, setServices] = useState([{ id: 0, name: "", duration: "30", price: "" }]);
  const [nextRowId, setNextRowId] = useState(1);
  const [paypalEmail, setPayPalEmail] = useState("");
  const [transferEnabled, setTransferEnabled] = useState(true);
  const [transfer, setTransfer] = useState({ bankName: "", holder: "", number: "", notes: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [approvedPlan, setApprovedPlan] = useState<OnboardingInput["plan"] | null>(null);

  useEffect(() => {
    let mounted = true;
    void fetch("/api/onboarding/trial", { cache: "no-store" }).then((res) => res.json()).then(({ trial }) => {
      if (!mounted || (trial?.plan !== "basic" && trial?.plan !== "pro")) return;
      setPlan(trial.plan);
      if (trial.approved) {
        setApprovedPlan(trial.plan);
        setStep("business");
      }
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);

  const steps: Step[] = ["plan", "business", "employees", "services", ...(plan === "pro" ? ["paypal" as const] : []), "transfer"];
  const current = steps.indexOf(step);
  const hours = days.filter((entry) => entry.active).map(({ day, start, end }) => ({ day, start, end }));
  const limit = plan ? EMPLOYEE_LIMITS[plan] : EMPLOYEE_LIMITS.basic;
  const serviceRows = services.map(({ name, duration, price }) => ({
    name, duration: duration.trim() ? Number(duration) : NaN, price: price.trim() ? Number(price) : NaN,
  }));
  const changeStep = (next: Step) => {
    setError("");
    setStep(next);
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setError("");
    switch (step) {
      case "plan":
        if (!plan) return setError("Elige un plan para continuar.");
        if (employees.length > limit) setEmployees(employees.slice(0, limit));
        if (approvedPlan !== plan) {
          setLoading(true);
          try {
            const res = await fetch("/api/onboarding/trial", { method: "POST",
              headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan }) });
            const trial = await res.json();
            if (!res.ok) return setError(trial.error || "No pudimos iniciar la prueba.");
            if (trial.approveUrl) { window.location.assign(trial.approveUrl); return; }
            if (trial.transactionId) {
              if (!(await payWithPaddle(trial.transactionId, trial.email))) {
                return setError("No se completó el pago. Puedes intentarlo de nuevo cuando quieras.");
              }
              // El webhook de Paddle confirma la prueba; se espera unos segundos.
              let confirmed = false;
              for (let i = 0; i < 15 && !confirmed; i++) {
                await new Promise((r) => setTimeout(r, 2000));
                const check = await fetch("/api/onboarding/trial", { cache: "no-store" }).then((r) => r.json());
                confirmed = check.trial?.approved === true && check.trial.plan === plan;
              }
              if (!confirmed) return setError("Recibimos tu pago, pero aún no se confirma. Espera un momento y pulsa de nuevo.");
            } else if (!trial.approved) return setError("No se confirmó el inicio de la prueba.");
            setApprovedPlan(plan);
            changeStep("business");
          } catch {
            setError("No pudimos iniciar la prueba. Intenta de nuevo.");
          } finally {
            setLoading(false);
          }
          return;
        }
        break;
      case "business":
        if (!businessInput.safeParse(business).success) return setError("Completa el nombre, un teléfono válido y el enlace del negocio.");
        if (!hoursInput.safeParse(hours).success) return setError("Revisa los horarios. El cierre debe ser posterior a la apertura.");
        break;
      case "employees":
        if (employees.length > limit || !employees.every((row) => employeeInput.safeParse(row).success)) {
          return setError("Completa el nombre de cada empleado y respeta el límite del plan.");
        }
        break;
      case "services":
        if (!serviceRows.every((row) => serviceInput.safeParse(row).success)) {
          return setError("Revisa el nombre, la duración y el precio de cada servicio.");
        }
        break;
      case "paypal":
        if (paypalEmail.trim() && !paypalEmailInput.safeParse(paypalEmail).success) {
          return setError("Escribe un correo válido de tu cuenta de PayPal o déjalo vacío.");
        }
        break;
      case "transfer":
        if (transferEnabled && !transferInput.safeParse(transfer).success) {
          return setError("Completa el banco, el titular y el número de cuenta.");
        }
        break;
    }

    if (step !== "transfer") return changeStep(steps[current + 1]);

    const input = onboardingInput.safeParse({
      plan, business, hours, employees, services: serviceRows,
      paypalEmail: plan === "pro" ? paypalEmail.trim() || null : null,
      transfer: transferEnabled ? transfer : null,
    });
    if (!input.success) return setError("Revisa los datos de configuración antes de terminar.");

    setLoading(true);
    try {
      const response = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input.data),
      });
      const data = await response.json();
      if (!response.ok) {
        if (data.field === "slug") setStep("business");
        setError(data.error ?? "No pudimos guardar la configuración. Intenta de nuevo.");
        return;
      }
      let trialActive = data.activated === true;
      if (data.subscriptionId) {
        try {
          const result = await fetch("/api/billing/activate", { method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ subscriptionId: data.subscriptionId }) });
          trialActive = result.ok && (await result.json()).active === true;
        } catch { /* Billing shows the pending activation for a safe retry. */ }
      }
      if (trialActive) toast.success("Tu prueba gratuita ya está activa.");
      else toast.info("Tu configuración se guardó. Verifica la activación de la prueba en Facturación.");
      router.replace("/billing");
      router.refresh();
    } catch {
      setError("No pudimos guardar la configuración. Intenta de nuevo.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <header className="mb-8">
        <h1 className="font-display text-5xl text-foreground md:text-6xl">Crea tu negocio</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Configura tu página de reservas y las formas de cobro de tu negocio.
        </p>
      </header>
      <ol aria-label="Pasos" className="mb-6 grid grid-cols-3 gap-3 sm:flex">
        {steps.map((item, index) => (
          <li key={item} aria-current={item === step ? "step" : undefined} className="min-w-0 flex-1 text-xs sm:text-sm">
            <span aria-hidden="true" className={index <= current ? "mb-2 block h-1 bg-primary" : "mb-2 block h-1 bg-muted"} />
            <span className={item === step ? "font-semibold text-foreground" : "text-muted-foreground"}>
              {index + 1}. {labels[item]}
            </span>
          </li>
        ))}
      </ol>

      <form onSubmit={submit} className="space-y-5 bg-card p-4 sm:p-6">
        {step === "plan" && (
          <fieldset className="space-y-4">
            <legend className="text-lg font-bold">Elige tu plan</legend>
            <p className="text-sm text-muted-foreground">US$0 hoy. Registra tu método de pago para empezar una prueba de 14 días. Después se renovará mensualmente, a menos que canceles antes del primer cobro. Revisa la fecha de cobro en la confirmación. Te avisaremos por correo 3 días y 1 día antes.</p>
            {(["basic", "pro"] as const).map((item) => (
              <label key={item} className="flex cursor-pointer items-start gap-3 border border-border p-4 has-checked:border-primary">
                <input type="radio" name="plan" checked={plan === item} onChange={() => setPlan(item)} className="mt-1 accent-primary" />
                <span>
                  <span className="block font-semibold">{PLAN_NAMES[item]} · {item === "pro" ? "US$180" : "US$90"}/mes después de la prueba, más impuesto si aplica en tu país</span>
                  <span className="text-sm text-muted-foreground">
                    {item === "pro" ? "Hasta 5 empleados. Transferencias y PayPal al activar Pro." : "1 empleado. Cobros por transferencia."}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        )}

        {step === "business" && (
          <section className="space-y-4" aria-labelledby="business-step">
            <h2 id="business-step" className="text-lg font-bold">Datos del negocio</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="business-name" label="Nombre del negocio">
                <Input id="business-name" autoComplete="organization" value={business.name} maxLength={100} required onChange={(event) => {
                  const name = event.target.value;
                  setBusiness({ ...business, name, slug: customSlug ? business.slug : slugify(name).slice(0, 64).replace(/-$/, "") });
                }} />
              </Field>
              <Field id="business-phone" label="Teléfono de contacto">
                <Input id="business-phone" type="tel" autoComplete="tel" value={business.phone} maxLength={35} required onChange={(event) => setBusiness({ ...business, phone: event.target.value })} />
              </Field>
            </div>
            <Field id="business-address" label="Dirección (opcional)">
              <Input id="business-address" autoComplete="street-address" value={business.address} maxLength={200} onChange={(event) => setBusiness({ ...business, address: event.target.value })} />
            </Field>
            <Field id="business-description" label="Descripción (opcional)">
              <Textarea id="business-description" value={business.description} rows={2} maxLength={500} onChange={(event) => setBusiness({ ...business, description: event.target.value })} />
            </Field>
            <Field id="business-slug" label="Tu enlace público">
              <div className="flex items-center gap-2">
                <span className="shrink-0 text-sm text-muted-foreground">{SITE_HOST}/</span>
                <Input id="business-slug" value={business.slug} maxLength={64} spellCheck={false} required onChange={(event) => {
                  setCustomSlug(true);
                  setBusiness({ ...business, slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") });
                }} />
              </div>
            </Field>
            <fieldset className="space-y-2 border-t border-border pt-4">
              <legend className="text-sm font-semibold">Horario del negocio</legend>
              <p className="text-sm text-muted-foreground">Puedes configurarlo ahora o en el panel. Sin horario no se pueden hacer reservas.</p>
              {DAYS.map(([day, label], index) => (
                <div key={day} className="flex flex-wrap items-center gap-2">
                  <label className="flex min-w-28 items-center gap-2 text-sm">
                    <input type="checkbox" checked={days[index].active} className="accent-primary" onChange={(event) => {
                      const active = event.target.checked;
                      setDays(days.map((row, i) => i === index ? { ...row, active } : row));
                    }} />
                    {label}
                  </label>
                  {days[index].active && (
                    <>
                      <TimeSelect aria-label={label + ", desde"} value={days[index].start} onChange={(start) => setDays(days.map((row, i) => i === index ? { ...row, start } : row))} />
                      <TimeSelect aria-label={label + ", hasta"} value={days[index].end} onChange={(end) => setDays(days.map((row, i) => i === index ? { ...row, end } : row))} />
                    </>
                  )}
                </div>
              ))}
            </fieldset>
          </section>
        )}

        {step === "employees" && (
          <section className="space-y-4" aria-labelledby="employee-step">
            <h2 id="employee-step" className="text-lg font-bold">Crea tu equipo</h2>
            <p className="text-sm text-muted-foreground">
              {plan === "pro" ? "Puedes registrar hasta 5 empleados. Antes de activar Pro, solo el primero podrá recibir reservas." : "Basic permite un empleado. Si atiendes tú, usa tu nombre."}
            </p>
            {employees.map(({ id, name, specialty }, i) => (
              <div key={id} className="space-y-3 border border-border p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold">Empleado {i + 1}</p>
                  {i > 0 && <Button type="button" variant="ghost" aria-label={"Quitar empleado " + (i + 1)} onClick={() => setEmployees(employees.filter((row) => row.id !== id))}><Trash2 /></Button>}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field id={"employee-name-" + id} label="Nombre">
                    <Input id={"employee-name-" + id} value={name} maxLength={100} required onChange={(event) => setEmployees(employees.map((row) => row.id === id ? { ...row, name: event.target.value } : row))} />
                  </Field>
                  <Field id={"employee-specialty-" + id} label="Especialidad (opcional)">
                    <Input id={"employee-specialty-" + id} value={specialty} maxLength={100} onChange={(event) => setEmployees(employees.map((row) => row.id === id ? { ...row, specialty: event.target.value } : row))} />
                  </Field>
                </div>
              </div>
            ))}
            {employees.length < limit && <Button type="button" variant="outline" onClick={() => {
              setEmployees([...employees, { id: nextRowId, name: "", specialty: "" }]);
              setNextRowId(nextRowId + 1);
            }}><Plus /> Agregar empleado</Button>}
          </section>
        )}

        {step === "services" && (
          <section className="space-y-4" aria-labelledby="services-step">
            <h2 id="services-step" className="text-lg font-bold">Crea tus servicios</h2>
            <p className="text-sm text-muted-foreground">Agrega al menos uno. Puedes editarlos o agregar más desde tu panel.</p>
            {services.map(({ id, name, duration, price }, i) => (
              <div key={id} className="space-y-3 border border-border p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold">Servicio {i + 1}</p>
                  {i > 0 && <Button type="button" variant="ghost" aria-label={"Quitar servicio " + (i + 1)} onClick={() => setServices(services.filter((row) => row.id !== id))}><Trash2 /></Button>}
                </div>
                <Field id={"service-name-" + id} label="Nombre del servicio">
                  <Input id={"service-name-" + id} value={name} maxLength={100} required onChange={(event) => setServices(services.map((row) => row.id === id ? { ...row, name: event.target.value } : row))} />
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field id={"service-duration-" + id} label="Duración (minutos)">
                    <Input id={"service-duration-" + id} type="number" min={5} max={1440} value={duration} required onChange={(event) => setServices(services.map((row) => row.id === id ? { ...row, duration: event.target.value } : row))} />
                  </Field>
                  <Field id={"service-price-" + id} label="Precio (RD$)">
                    <Input id={"service-price-" + id} type="number" min={0} max={99999999.99} step="0.01" value={price} required onChange={(event) => setServices(services.map((row) => row.id === id ? { ...row, price: event.target.value } : row))} />
                  </Field>
                </div>
              </div>
            ))}
            {services.length < 30 && <Button type="button" variant="outline" onClick={() => {
              setServices([...services, { id: nextRowId, name: "", duration: "30", price: "" }]);
              setNextRowId(nextRowId + 1);
            }}><Plus /> Agregar servicio</Button>}
          </section>
        )}

        {step === "paypal" && (
          <section className="space-y-4" aria-labelledby="paypal-step">
            <h2 id="paypal-step" className="text-lg font-bold">Recibe pagos por PayPal</h2>
            <p className="text-sm text-muted-foreground">Usa el correo de la cuenta de PayPal del negocio. El cobro se habilita cuando tu plan Pro esté vigente.</p>
            <Field id="paypal-email" label="Correo electrónico de PayPal (opcional)">
              <Input id="paypal-email" type="email" value={paypalEmail} maxLength={254} onChange={(event) => setPayPalEmail(event.target.value)} />
            </Field>
          </section>
        )}

        {step === "transfer" && (
          <section className="space-y-4" aria-labelledby="transfer-step">
            <h2 id="transfer-step" className="text-lg font-bold">Recibe transferencias</h2>
            <p className="text-sm text-muted-foreground">Estos son los datos que verán los clientes al elegir transferencia.</p>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={transferEnabled} className="accent-primary" onChange={(event) => setTransferEnabled(event.target.checked)} />
              Aceptar transferencias bancarias
            </label>
            {transferEnabled && (
              <>
                <Field id="bank-name" label="Banco">
                  <Input id="bank-name" value={transfer.bankName} maxLength={100} required onChange={(event) => setTransfer({ ...transfer, bankName: event.target.value })} />
                </Field>
                <Field id="bank-holder" label="Titular de la cuenta">
                  <Input id="bank-holder" value={transfer.holder} maxLength={120} required onChange={(event) => setTransfer({ ...transfer, holder: event.target.value })} />
                </Field>
                <Field id="bank-number" label="Número de cuenta">
                  <Input id="bank-number" value={transfer.number} maxLength={50} required onChange={(event) => setTransfer({ ...transfer, number: event.target.value })} />
                </Field>
                <Field id="bank-notes" label="Instrucciones de pago (opcional)">
                  <Textarea id="bank-notes" value={transfer.notes} maxLength={500} onChange={(event) => setTransfer({ ...transfer, notes: event.target.value })} />
                </Field>
              </>
            )}
          </section>
        )}

        {error && <p role="alert" className="border-l-2 border-destructive pl-3 text-sm text-destructive">{error}</p>}
        <footer className="flex justify-between gap-3 border-t border-border pt-5">
          {current > 0
            ? <Button type="button" variant="ghost" disabled={loading} onClick={() => changeStep(steps[current - 1])}><ChevronLeft /> Atrás</Button>
            : <span />}
          <Button type="submit" disabled={loading}>
            {loading ? "Guardando…" : step === "transfer" ? "Crear negocio e iniciar prueba" : step === "plan" && approvedPlan !== plan ? "Iniciar prueba gratis" : "Continuar"}
            {step !== "transfer" && <ChevronRight />}
          </Button>
        </footer>
      </form>
    </div>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label>{children}</div>;
}
