import { redirect } from "next/navigation";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import ClientHistory, {
  type HistoryAppointment,
} from "@/components/client-history/client-history";

export const dynamic = "force-dynamic";

export default async function HistoryPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // Authorize appointments with the user's session before accessing public
  // business summaries. No caller-supplied business IDs reach the service role.
  const { data: appointments } = await supabase
    .from("appointments")
    .select("id, business_id, date, start_time, end_time, status, cancel_token, services(name)")
    .eq("client_id", user.id)
    .eq("client_identity_verified", true)
    .order("date", { ascending: false });

  const businessIds = [...new Set((appointments ?? []).map(({ business_id }) => business_id))];
  const { data: businesses } = businessIds.length
    ? await createServiceClient().from("businesses").select("id, name, slug, phone, timezone").in("id", businessIds)
    : { data: [] };
  const byId = new Map((businesses ?? []).map(({ id, ...business }) => [id, business]));
  const history: HistoryAppointment[] = (appointments ?? []).map(({ business_id, ...appointment }) => ({
    ...appointment,
    businesses: byId.get(business_id) ?? null,
  }));

  return <ClientHistory appointments={history} />;
}
