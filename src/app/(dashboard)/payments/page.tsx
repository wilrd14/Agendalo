import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import PaymentsList, { type PaymentRow } from "@/components/payments/payments-list";
import { getActiveBusinessPlan } from "@/lib/plans";

export const dynamic = "force-dynamic";

export default async function PaymentsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: business } = await supabase
    .from("businesses")
    .select("id, name, currency")
    .eq("owner_id", user.id)
    .maybeSingle();

  if (!business) {
    redirect("/onboarding");
  }

  const [{ data }, plan] = await Promise.all([
    supabase
      .from("payments")
      .select(
        "id, amount, currency, method, status, paypal_transaction_id, is_deposit, created_at, appointment_id, appointments(start_time, date, services(name), users!appointments_client_id_fkey(full_name))"
      )
      .eq("business_id", business.id)
      .order("created_at", { ascending: false }),
    getActiveBusinessPlan(supabase, business.id),
  ]);

  const rows = (data ?? []) as unknown as PaymentRow[];

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <h1 className="font-display text-5xl md:text-6xl text-foreground">Pagos</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Historial de pagos de {business.name}
        </p>
      </div>
      <PaymentsList
        payments={rows}
        defaultCurrency={business.currency}
        plan={plan}
      />
    </div>
  );
}
