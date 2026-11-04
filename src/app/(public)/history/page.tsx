import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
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

  // RLS: el cliente solo ve sus propias citas. El cancel_token es suyo (le
  // llega por correo), así que puede verlo para el enlace de cancelar.
  const { data: appointments } = await supabase
    .from("appointments")
    .select(
      "id, date, start_time, end_time, status, cancel_token, services(name), businesses(name, slug, phone, timezone)"
    )
    .eq("client_id", user.id)
    .order("date", { ascending: false });

  return <ClientHistory appointments={(appointments ?? []) as HistoryAppointment[]} />;
}
