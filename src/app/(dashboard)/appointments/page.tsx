import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import AppointmentsManager from "@/components/appointments/appointments-manager";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { nowInTimezone } from "@/lib/business-time";

export const dynamic = "force-dynamic";

export default async function AppointmentsPage() {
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

  const { data: appointments } = await supabase
    .from("appointments")
    .select(
      "id, business_id, service_id, client_contact_name, client_contact_email, client_contact_phone, date, start_time, end_time, status, notes, deposit_amount, deposit_status, cancellation_reason, transfer_receipt_status, transfer_receipt_uploaded_at, transfer_receipt_note, services(name, price, currency), payments(amount, currency, status, is_deposit, method)"
    )
    .eq("business_id", business.id)
    .order("date", { ascending: false });

  const now = nowInTimezone(business.timezone);

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <h1 className="font-display text-5xl md:text-6xl text-foreground">Citas</h1>
        <p className="mt-2 text-sm text-muted-foreground">Confirma, completa o cancela las reservas de tus clientes</p>
      </div>
      {business.slug ? (
        <AppointmentsManager
          initialAppointments={(appointments ?? []) as never}
          today={now.date}
          now={now}
          publicUrl={`/${business.slug}`}
        />
      ) : (
        <div className="bg-card px-6 py-8">
          <h2 className="text-lg font-semibold">Configuración incompleta</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Necesitas completar la configuración de tu negocio.
          </p>
          <Link href="/onboarding" className={buttonVariants({ className: "mt-5" })}>
            Completar configuración
          </Link>
        </div>
      )}
    </div>
  );
}
