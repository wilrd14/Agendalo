import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import CalendarView from "@/components/calendar/calendar-view";
import { nowInTimezone } from "@/lib/business-time";

export const dynamic = "force-dynamic";

export default async function CalendarPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: business } = await supabase
    .from("businesses")
    .select("id, timezone")
    .eq("owner_id", user.id)
    .maybeSingle();

  if (!business) {
    redirect("/onboarding");
  }

  const { data: appointments } = await supabase
    .from("appointments")
    .select(
      "id, date, start_time, end_time, status, services(name), users!appointments_client_id_fkey(full_name)"
    )
    .eq("business_id", business.id)
    .order("start_time", { ascending: true });

  const now = nowInTimezone(business.timezone);

  return (
    <div>
      <div className="mb-6">
        <h1 className="font-display text-5xl md:text-6xl text-foreground">Calendario</h1>
        <p className="mt-2 text-sm text-muted-foreground">Tu semana de citas, de lunes a domingo</p>
      </div>
      <CalendarView
        initialAppointments={(appointments ?? []) as never}
        today={now.date}
        nowTime={now.time}
      />
    </div>
  );
}
