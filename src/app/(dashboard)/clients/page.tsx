import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import ClientsList from "@/components/clients/clients-list";
import { aggregateBookingContacts } from "@/lib/booking-contact";

export const dynamic = "force-dynamic";

export default async function ClientsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: business } = await supabase
    .from("businesses")
    .select("id, slug")
    .eq("owner_id", user.id)
    .maybeSingle();

  if (!business) {
    redirect("/onboarding");
  }

  const { data: appointments } = await supabase
    .from("appointments")
    .select("id, client_id, client_identity_verified, client_contact_name, client_contact_email, client_contact_phone, status, date, start_time")
    .eq("business_id", business.id)
    .order("date", { ascending: false })
    .order("start_time", { ascending: false });

  const clients = aggregateBookingContacts(appointments ?? []);

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <h1 className="font-display text-5xl md:text-6xl text-foreground">Clientes</h1>
        <p className="mt-2 text-sm text-muted-foreground">Todas las personas que han reservado contigo</p>
      </div>
      <ClientsList
        clients={clients}
        publicUrl={business.slug ? "/" + business.slug : undefined}
      />
    </div>
  );
}
