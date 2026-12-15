import { notFound } from "next/navigation";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { getPayPalEligibility, isProPlan } from "@/lib/plans";
import { getBookableEmployees } from "@/lib/booking";
import { effectiveAvailability } from "@/lib/availability";
import BookingFlow from "@/components/booking/booking-flow";
import { hasBusinessBookingAccess } from "@/lib/signup-trial";
import PublicNotice from "@/components/booking/public-notice";
import { resolveConversionRate } from "@/lib/divisa";

export const dynamic = "force-dynamic";

export default async function BookPage({
  params,
}: {
  params: Promise<{ business: string }>;
}) {
  const { business } = await params;
  const supabase = await createClient();
  const serviceSupabase = createServiceClient();

  const { data: businessData } = await serviceSupabase
    .from("businesses")
    .select("id, name, slug, primary_color, currency, timezone, signup_trial_required, deposit_required, deposit_type, deposit_percentage, deposit_fixed_amount")
    .eq("slug", business)
    .single();

  if (!businessData) {
    notFound();
  }

  const { data: services } = await serviceSupabase
    .from("services")
    .select("id, name, description, duration_minutes, price, currency")
    .eq("business_id", businessData.id)
    .eq("is_active", true);

  const { data: availability } = await serviceSupabase
    .from("availability")
    .select("id, day_of_week, start_time, end_time, employee_id")
    .eq("business_id", businessData.id)
    .eq("is_active", true);

  // A-1: business_payment_methods can no longer be read anonymously (RLS
  // now restricts SELECT to the owner + service role, see migration 0018 —
  // it used to be `FOR SELECT USING (true)`, exposing every business' bank
  // account details to anyone with the anon key). The public booking page
  // needs this data for exactly one business, so it's fetched here with the
  // service role and passed down as a prop instead of letting the client
  // component query it directly.
  if (businessData.signup_trial_required && !await hasBusinessBookingAccess(serviceSupabase,businessData.id)) {
    return <PublicNotice title="Reservas no disponibles" description="Este negocio no está recibiendo reservas en línea." actions={[{ href: `/${business}`, label: "Ver negocio" }]} />;
  }
  const { data: paymentMethodsData } = await serviceSupabase
    .from("business_payment_methods")
    .select("type, bank_name, account_holder, account_number, transfer_notes, is_enabled, paypal_email, paypal_conversion_rate")
    .eq("business_id", businessData.id)
    .eq("is_enabled", true);

  const transferMethod = (paymentMethodsData ?? []).find(
    (m: { type: string }) => m.type === "transfer"
  ) as
    | {
        bank_name: string | null;
        account_holder: string | null;
        account_number: string | null;
        transfer_notes: string | null;
      }
    | undefined;

  const paypalMethod = (paymentMethodsData ?? []).find(
    (m: { type: string }) => m.type === "paypal"
  ) as
    | {
        is_enabled: boolean;
        paypal_conversion_rate: number | null;
        paypal_email: string | null;
      }
    | undefined;

  // El plan se consulta con service role: la página de reservas es pública.
  const paypalEligibility = await getPayPalEligibility(serviceSupabase, businessData.id);

  // Tasa del dueño si la fijó; si no, la del Banco Central del día (Divisa).
  const paypalRate = paypalEligibility.allowed && paypalMethod?.is_enabled
    ? await resolveConversionRate(paypalMethod.paypal_conversion_rate)
    : { rate: 0, auto: null };
  const hasConfiguredPaypal =
    (paypalMethod?.is_enabled ?? false) && Boolean(paypalMethod?.paypal_email?.trim()) && paypalRate.rate > 0;

  // El depósito para garantizar citas es una función exclusiva del plan Pro
  // (sin prueba gratuita) y requiere PayPal configurado para poder cobrarse
  // en línea. Si el negocio no tiene PayPal habilitado, no se exige
  // depósito: no hay forma de cobrarlo online y la cita sigue el flujo
  // manual habitual.
  const businessPlan = paypalEligibility.plan;

  // Solo se ofrecen los primeros EMPLOYEE_LIMITS[plan] empleados activos por
  // antigüedad (sin plan, el límite de Basic): los mismos que el servidor
  // acepta y asigna. Los horarios propios por empleado son de Pro.
  const employees = await getBookableEmployees(serviceSupabase, businessData.id, businessPlan);
  const bookingAvailability = effectiveAvailability(
    availability ?? [],
    isProPlan(businessPlan)
  );
  const depositRequired =
    isProPlan(businessPlan) &&
    Boolean(businessData.deposit_required) &&
    paypalEligibility.allowed &&
    hasConfiguredPaypal;

  // Cliente con sesión: se prerrellenan nombre, email y teléfono en «Tus
  // datos». RLS deja a cada usuario leer su propia fila de users.
  let defaultClient: { name: string | null; email: string | null; phone: string | null } | null =
    null;
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const { data: profile } = await supabase
        .from("users")
        .select("full_name, email, phone")
        .eq("id", user.id)
        .maybeSingle();
      defaultClient = {
        name: profile?.full_name ?? null,
        email: profile?.email ?? user.email ?? null,
        phone: profile?.phone ?? null,
      };
    }
  } catch {
    defaultClient = null;
  }

  const businessProps = {
    id: businessData.id,
    name: businessData.name,
    primary_color: businessData.primary_color,
    currency: businessData.currency,
    timezone: businessData.timezone,
  };

  return (
    <main className="mx-auto max-w-6xl px-4 pb-8 pt-6 sm:px-8 sm:pt-10">
      <header className="mb-8 sm:mb-12">
        <Link
          href={`/${businessData.slug}`}
          className="-ml-2 inline-flex min-h-11 items-center gap-1 px-2 text-sm font-semibold underline-offset-4 hover:underline"
        >
          <ChevronLeft className="size-4" aria-hidden />
          Ver el negocio
        </Link>
        <h1 className="font-display mt-2 text-balance break-words text-[2.5rem] sm:text-6xl">
          {businessData.name}
        </h1>
      </header>
      <BookingFlow
        business={businessProps}
        services={services ?? []}
        availability={bookingAvailability}
        employees={employees.map(({ id, name, specialty }) => ({ id, name, specialty }))}
        token={businessData.slug}
        transferMethod={transferMethod ? {
          bank_name: transferMethod.bank_name,
          account_holder: transferMethod.account_holder,
          account_number: transferMethod.account_number,
          transfer_notes: transferMethod.transfer_notes,
        } : undefined}
        paypalEnabled={
          paypalEligibility.allowed && hasConfiguredPaypal
        }
        paypalConversionRate={paypalRate.rate}
        paypalRateIsAuto={paypalRate.auto !== null}
        depositRequired={depositRequired}
        depositType={(businessData.deposit_type as "percentage" | "fixed") ?? "percentage"}
        depositPercentage={Number(businessData.deposit_percentage ?? 20)}
        depositFixedAmount={Number(businessData.deposit_fixed_amount ?? 0)}
        defaultClient={defaultClient}
      />
    </main>
  );
}
