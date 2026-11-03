import { createClient } from "@/lib/supabase/server";
import Link from "next/link";
import { SITE_HOST } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { StatusTag, shortTime } from "@/components/appointments/status-tag";
import { nowInTimezone } from "@/lib/business-time";
import { addDays, format } from "date-fns";
import { es } from "date-fns/locale";
import { ArrowRight } from "lucide-react";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

interface OverviewAppointment {
  id: string;
  date: string;
  start_time: string;
  end_time: string;
  status: string;
  employee_id: string | null;
  deposit_amount: number | null;
  deposit_status: string | null;
  services: { name: string | null; price: number | null } | null;
  users: { full_name: string | null } | null;
}

function dayFromIso(date: string) {
  return new Date(date + "T00:00:00");
}

function formatMoney(amount: number, currency: string) {
  return `${currency} ${amount.toLocaleString("es-DO", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export default async function OverviewPage() {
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

  const now = nowInTimezone(business.timezone);
  const today = now.date;
  const tomorrow = format(addDays(dayFromIso(today), 1), "yyyy-MM-dd");

  const [appointmentsRes, servicesRes, employeesRes] = await Promise.all([
    supabase
      .from("appointments")
      .select(
        "id, date, start_time, end_time, status, employee_id, deposit_amount, deposit_status, services(name, price), users!appointments_client_id_fkey(full_name)"
      )
      .eq("business_id", business.id)
      .order("date", { ascending: true })
      .order("start_time", { ascending: true }),
    supabase
      .from("services")
      .select("id")
      .eq("business_id", business.id)
      .eq("is_active", true),
    supabase
      .from("employees")
      .select("id, name")
      .eq("business_id", business.id),
  ]);

  const appointments = (appointmentsRes.data ??
    []) as unknown as OverviewAppointment[];
  const activeServices = servicesRes.data?.length ?? 0;
  const employeeName = new Map(
    ((employeesRes.data ?? []) as { id: string; name: string }[]).map((e) => [
      e.id,
      e.name,
    ])
  );
  const currency: string = business.currency ?? "DOP";

  const isOpen = (a: OverviewAppointment) =>
    a.status === "pending" || a.status === "confirmed";
  const hasNotEnded = (a: OverviewAppointment) =>
    a.date > today || (a.date === today && shortTime(a.end_time) > now.time);
  const hasStarted = (a: OverviewAppointment) =>
    a.date < today || (a.date === today && shortTime(a.start_time) <= now.time);

  // La próxima cita: la primera abierta que todavía no ha terminado.
  const next = appointments.find((a) => isOpen(a) && hasNotEnded(a)) ?? null;
  const todays = appointments.filter((a) => a.date === today);

  const toConfirm = appointments.filter(
    (a) => a.status === "pending" && hasNotEnded(a)
  );
  const depositsDue = appointments.filter(
    (a) =>
      isOpen(a) &&
      hasNotEnded(a) &&
      Number(a.deposit_amount) > 0 &&
      a.deposit_status === "unpaid"
  );
  const refundsToRecord = appointments.filter(
    (a) =>
      a.status === "cancelled" &&
      Number(a.deposit_amount) > 0 &&
      a.deposit_status === "paid"
  );
  const moneyItems = [
    ...depositsDue.map((a) => ({ appt: a, label: "Depósito por cobrar" })),
    ...refundsToRecord.map((a) => ({
      appt: a,
      label: "Cancelada con depósito pagado",
    })),
  ];

  const dayWord = (date: string) =>
    date === today
      ? "Hoy"
      : date === tomorrow
        ? "Mañana"
        : format(dayFromIso(date), "EEE d MMM", { locale: es });

  const publicUrl = `/${business.slug}`;

  return (
    <div className="mx-auto max-w-6xl space-y-10">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <h1 className="font-display text-5xl md:text-6xl text-foreground text-balance [overflow-wrap:anywhere]">
            {business.name}
          </h1>
          <p className="mt-2 text-muted-foreground first-letter:uppercase">
            {format(dayFromIso(today), "EEEE, d 'de' MMMM", { locale: es })}
            {" · "}
            <span className="tabular">{now.time}</span>
          </p>
        </div>
        <Link
          href="/calendar"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground underline"
        >
          Ver la semana <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* El afiche de hoy: la próxima cita */}
        <section
          aria-labelledby="proxima-cita"
          className="bg-card p-6 md:p-8 lg:col-span-7"
        >
          <div className="flex items-center justify-between gap-4">
            <h2 id="proxima-cita" className="text-base font-semibold">
              Próxima cita
            </h2>
            {next && <StatusTag status={next.status} />}
          </div>

          {next ? (
            <>
              <div className="mt-6 space-y-3">
                <p className="font-display text-6xl md:text-7xl text-balance [overflow-wrap:anywhere]">
                  {next.services?.name ?? "Servicio"}
                </p>
                <p className="font-display text-4xl md:text-5xl text-foreground/75 [overflow-wrap:anywhere]">
                  {next.users?.full_name ?? "Cliente"}
                </p>
                <p className="font-display text-5xl md:text-6xl tabular">
                  {dayWord(next.date)}{" "}
                  <span className="marker">{shortTime(next.start_time)}</span>
                </p>
              </div>
              <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-4 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-muted-foreground">Con</dt>
                  <dd className="font-semibold">
                    {(next.employee_id && employeeName.get(next.employee_id)) ||
                      "Sin asignar"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Termina</dt>
                  <dd className="font-semibold tabular">
                    {shortTime(next.end_time)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Precio</dt>
                  <dd className="font-semibold tabular">
                    {next.services?.price != null
                      ? formatMoney(Number(next.services.price), currency)
                      : "—"}
                  </dd>
                </div>
              </dl>
              <Link
                href="/appointments"
                className="mt-8 inline-flex items-center gap-1.5 text-sm font-semibold underline"
              >
                Ver en Citas <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </>
          ) : (
            <div className="mt-6">
              <p className="font-display text-5xl md:text-6xl text-balance">
                Sin citas por delante
              </p>
              {activeServices === 0 ? (
                <>
                  <p className="mt-4 max-w-prose text-muted-foreground">
                    Tus clientes todavía no pueden reservar: crea tu primer
                    servicio y tu página quedará lista.
                  </p>
                  <Link
                    href="/services"
                    className={buttonVariants({ className: "mt-6" })}
                  >
                    Crear un servicio
                  </Link>
                </>
              ) : (
                <>
                  <p className="mt-4 max-w-prose text-muted-foreground">
                    Comparte tu página de reservas por WhatsApp o en tus redes;
                    cada reserva nueva aparecerá aquí.
                  </p>
                  <Link
                    href={publicUrl}
                    target="_blank"
                    className="mt-4 inline-block text-sm font-semibold underline [overflow-wrap:anywhere]"
                  >
                    {SITE_HOST}/{business.slug}
                  </Link>
                </>
              )}
            </div>
          )}
        </section>

        {/* La agenda de hoy, en orden */}
        <section aria-labelledby="agenda-hoy" className="lg:col-span-5">
          <div className="flex items-baseline justify-between gap-4 border-b border-foreground pb-2">
            <h2 id="agenda-hoy" className="text-base font-semibold">
              Agenda de hoy
            </h2>
            <span className="text-sm text-muted-foreground tabular">
              {todays.length === 1 ? "1 cita" : `${todays.length} citas`}
            </span>
          </div>
          {todays.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">
              Hoy no tienes citas.{" "}
              <Link href="/calendar" className="font-semibold text-foreground underline">
                Ver el resto de la semana
              </Link>
            </p>
          ) : (
            <ol className="divide-y divide-border">
              {todays.map((appt) => {
                const done = hasStarted(appt) && !hasNotEnded(appt);
                const dim = done || appt.status === "cancelled";
                return (
                  <li
                    key={appt.id}
                    className={`grid grid-cols-[3.5rem_1fr_auto] items-center gap-3 py-3 ${
                      dim ? "text-muted-foreground" : ""
                    }`}
                  >
                    <span className="font-semibold tabular">
                      {shortTime(appt.start_time)}
                    </span>
                    <span className="min-w-0">
                      <span
                        className={`block truncate font-medium ${
                          dim ? "" : "text-foreground"
                        }`}
                      >
                        {appt.services?.name ?? "Servicio"}
                      </span>
                      <span className="block truncate text-sm text-muted-foreground">
                        {appt.users?.full_name ?? "Cliente"}
                        {appt.employee_id && employeeName.get(appt.employee_id)
                          ? ` · con ${employeeName.get(appt.employee_id)}`
                          : ""}
                      </span>
                    </span>
                    <StatusTag status={appt.status} />
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>

      {/* Lo que requiere acción */}
      <section aria-labelledby="requiere-accion" className="space-y-4">
        <h2 id="requiere-accion" className="text-base font-semibold">
          Requiere tu atención
        </h2>
        {toConfirm.length === 0 && moneyItems.length === 0 ? (
          <p className="bg-muted px-4 py-4 text-sm text-muted-foreground">
            Nada pendiente: no hay citas por confirmar ni depósitos por revisar.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:items-start">
            <div className="bg-card p-5">
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="font-semibold">Por confirmar</h3>
                <span className="font-display text-4xl tabular">
                  {toConfirm.length}
                </span>
              </div>
              {toConfirm.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  Todas tus próximas citas están confirmadas.
                </p>
              ) : (
                <>
                  <ul className="mt-3 divide-y divide-border">
                    {toConfirm.slice(0, 5).map((appt) => (
                      <li
                        key={appt.id}
                        className="grid grid-cols-[7.5rem_1fr] gap-3 py-2.5 text-sm"
                      >
                        <span className="tabular text-muted-foreground first-letter:uppercase">
                          {dayWord(appt.date)} {shortTime(appt.start_time)}
                        </span>
                        <span className="min-w-0 truncate">
                          <span className="font-medium">
                            {appt.users?.full_name ?? "Cliente"}
                          </span>
                          <span className="text-muted-foreground">
                            {" · "}
                            {appt.services?.name ?? "Servicio"}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <Link
                    href="/appointments"
                    className={buttonVariants({ className: "mt-4 w-full sm:w-auto" })}
                  >
                    Confirmar en Citas
                  </Link>
                </>
              )}
            </div>

            <div className="bg-card p-5">
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="font-semibold">Depósitos</h3>
                <span className="font-display text-4xl tabular">
                  {moneyItems.length}
                </span>
              </div>
              {moneyItems.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  No hay depósitos por cobrar ni reembolsos por registrar.
                </p>
              ) : (
                <>
                  <ul className="mt-3 divide-y divide-border">
                    {moneyItems.slice(0, 5).map(({ appt, label }) => (
                      <li
                        key={appt.id}
                        className="flex items-start justify-between gap-3 py-2.5 text-sm"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium">
                            {appt.users?.full_name ?? "Cliente"}
                          </span>
                          <span className="block truncate text-muted-foreground">
                            {label} · {dayWord(appt.date)}{" "}
                            {shortTime(appt.start_time)}
                          </span>
                        </span>
                        <span className="shrink-0 font-semibold tabular">
                          {formatMoney(Number(appt.deposit_amount), currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <Link
                    href="/appointments"
                    className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold underline"
                  >
                    Revisar en Citas <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
