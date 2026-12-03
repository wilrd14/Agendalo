import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import BusinessSettings from "@/components/settings/business-settings";
import AvailabilityManager from "@/components/availability/availability-manager";
import PaymentMethodsManager, {
  type PaymentMethod,
} from "@/components/settings/payment-methods-manager";
import CommunicationSettings from "@/components/communication/communication-settings";
import { getActiveBusinessPlan, getPayPalEligibility } from "@/lib/plans";
import { getBancoCentralUsdRate } from "@/lib/divisa";

export default async function SettingsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: business } = await supabase
    .from("businesses")
    .select("*")
    .eq("owner_id", user.id)
    .maybeSingle();

  if (!business) {
    redirect("/onboarding");
  }

  // Solo el horario del negocio: los horarios propios de empleados se
  // editan en Empleados.
  const { data: availability } = await supabase
    .from("availability")
    .select("*")
    .eq("business_id", business.id)
    .is("employee_id", null);

  const { data: paymentMethods } = await supabase
    .from("business_payment_methods")
    .select("*")
    .eq("business_id", business.id);

  const [plan, paypalEligibility, todayRate] = await Promise.all([
    getActiveBusinessPlan(supabase, business.id),
    getPayPalEligibility(supabase, { id: business.id, created_at: business.created_at }),
    getBancoCentralUsdRate(),
  ]);

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <h1 className="font-display text-5xl md:text-6xl text-foreground">Configuración</h1>
        <p className="mt-2 text-sm text-muted-foreground">Datos del negocio, horarios y métodos de pago</p>
      </div>
      <div className="space-y-10">
        <BusinessSettings business={business} />
        <PaymentMethodsManager
          businessId={business.id}
          businessCurrency={business.currency ?? "DOP"}
          initialMethods={(paymentMethods ?? []) as unknown as PaymentMethod[]}
          plan={plan}
          paypalAllowed={paypalEligibility.allowed}
          todayRate={todayRate}
          initialDeposit={{
            deposit_required: business.deposit_required ?? false,
            deposit_type: (business.deposit_type as "percentage" | "fixed") ?? "percentage",
            deposit_percentage: business.deposit_percentage ?? 20,
            deposit_fixed_amount: business.deposit_fixed_amount ?? 0,
          }}
        />
        <AvailabilityManager
          businessId={business.id}
          initialAvailability={availability ?? []}
        />
        <CommunicationSettings
          businessId={business.id}
          plan={plan}
          initialSmsEnabled={business.sms_reminders_enabled ?? false}
          initialTemplate={business.reminder_message_template ?? null}
        />
      </div>
    </div>
  );
}
