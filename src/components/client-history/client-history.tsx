import Link from "next/link";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { StatusTag } from "@/components/appointments/status-tag";
import { formatTime, minutesUntil, nowInTimezone } from "@/lib/business-time";
import { cancellationState, type CancellationState } from "@/lib/cancellation";

type One<T> = T | T[] | null;
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export interface HistoryAppointment {
  id: string;
  date: string;
  start_time: string;
  end_time: string;
  status: string;
  cancel_token: string | null;
  services: One<{ name: string }>;
  businesses: One<{
    name: string;
    slug?: string | null;
    phone?: string | null;
    timezone?: string | null;
  }>;
}

interface Row {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  status: string;
  serviceName: string;
  businessName: string;
  businessPhone: string | null;
  cancelHref: string | null;
  cancel: CancellationState;
}

/**
 * Separa en próximas (pendiente/confirmada y aún no empieza, en la zona del
 * negocio) y pasadas (el resto). Próximas de la más cercana a la más lejana;
 * pasadas de la más reciente a la más antigua.
 */
export function splitAppointments(
  appointments: HistoryAppointment[],
  now: Date = new Date()
): { upcoming: Row[]; past: Row[] } {
  const upcoming: Row[] = [];
  const past: Row[] = [];
  for (const a of appointments) {
    const business = one(a.businesses);
    const nowThere = nowInTimezone(business?.timezone, now);
    const row: Row = {
      id: a.id,
      date: a.date,
      startTime: formatTime(a.start_time),
      endTime: formatTime(a.end_time),
      status: a.status,
      serviceName: one(a.services)?.name ?? "Servicio",
      businessName: business?.name ?? "Negocio",
      businessPhone: business?.phone ?? null,
      cancelHref: a.cancel_token ? `/cancelar/${a.cancel_token}` : null,
      cancel: cancellationState(a, nowThere),
    };
    const isUpcoming =
      (a.status === "pending" || a.status === "confirmed") &&
      minutesUntil(a.date, a.start_time, nowThere) > 0;
    (isUpcoming ? upcoming : past).push(row);
  }
  const key = (r: Row) => `${r.date} ${r.startTime}`;
  upcoming.sort((x, y) => key(x).localeCompare(key(y)));
  past.sort((x, y) => key(y).localeCompare(key(x)));
  return { upcoming, past };
}

function shortDate(date: string) {
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return { day: "", num: date, month: "" };
  return {
    day: format(d, "EEE", { locale: es }).replace(".", ""),
    num: format(d, "d"),
    month: format(d, "MMM", { locale: es }).replace(".", ""),
  };
}

function AppointmentRow({ row, highlight, muted }: { row: Row; highlight?: boolean; muted?: boolean }) {
  const d = shortDate(row.date);
  return (
    <li
      className={`grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-4 gap-y-2 px-4 py-4 sm:grid-cols-[5.5rem_minmax(0,1fr)_auto] sm:items-center sm:px-5 ${
        muted ? "bg-tone-1 text-muted-foreground" : "bg-card"
      }`}
    >
      <div className="row-span-2 flex flex-col items-start sm:row-span-1" aria-hidden>
        <span className="text-xs font-semibold uppercase">{d.day}</span>
        <span className="font-display tabular text-4xl sm:text-5xl">{d.num}</span>
        <span className="text-xs font-semibold uppercase">{d.month}</span>
      </div>
      <div className="min-w-0">
        <p className="sr-only">
          {format(new Date(`${row.date}T00:00:00`), "EEEE d 'de' MMMM", { locale: es })}
        </p>
        <p className="flex flex-wrap items-baseline gap-x-3">
          <span className={`font-display tabular text-3xl sm:text-4xl ${highlight ? "marker" : ""}`}>
            {row.startTime}
          </span>
          {row.endTime && <span className="text-sm font-semibold tabular">hasta las {row.endTime}</span>}
        </p>
        <p className="mt-1 break-words text-lg font-bold leading-snug">{row.serviceName}</p>
        <p className="break-words text-sm">{row.businessName}</p>
      </div>
      <div className="col-start-2 flex flex-wrap items-center gap-x-4 gap-y-2 sm:col-start-3 sm:flex-col sm:items-end">
        <StatusTag status={row.status} />
        {!muted && row.cancel === "allowed" && row.cancelHref && (
          <Link
            href={row.cancelHref}
            className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4"
          >
            Cancelar cita
          </Link>
        )}
        {!muted && row.cancel === "too_late" && (
          <p className="max-w-[28ch] text-sm sm:text-right">
            Menos de 24 h: para cancelar escribe al negocio
            {row.businessPhone ? (
              <>
                {" "}al{" "}
                <a
                  href={`tel:${row.businessPhone.replace(/[^\d+]/g, "")}`}
                  className="font-semibold underline underline-offset-4 tabular"
                >
                  {row.businessPhone}
                </a>
              </>
            ) : null}
            .
          </p>
        )}
      </div>
    </li>
  );
}

export default function ClientHistory({
  appointments,
  now,
}: {
  appointments: HistoryAppointment[];
  /** Para pruebas; por defecto, ahora. */
  now?: Date;
}) {
  const { upcoming, past } = splitAppointments(appointments, now);

  return (
    <main className="mx-auto max-w-4xl px-4 pt-10 sm:px-8 sm:pt-16">
      <h1 className="font-display text-5xl sm:text-7xl">Mis citas</h1>

      <section aria-labelledby="proximas" className="mt-10">
        <h2 id="proximas" className="text-lg font-bold">
          Próximas <span className="tabular font-semibold text-muted-foreground">({upcoming.length})</span>
        </h2>
        {upcoming.length === 0 ? (
          <p className="mt-3 bg-tone-1 px-5 py-6 text-base">
            No tienes citas próximas. Cuando reserves, aparecerán aquí.
          </p>
        ) : (
          <ul className="mt-3 flex flex-col gap-1">
            {upcoming.map((row, i) => (
              <AppointmentRow key={row.id} row={row} highlight={i === 0} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="pasadas" className="mt-10">
        <h2 id="pasadas" className="text-lg font-bold">
          Pasadas y canceladas{" "}
          <span className="tabular font-semibold text-muted-foreground">({past.length})</span>
        </h2>
        {past.length === 0 ? (
          <p className="mt-3 bg-tone-1 px-5 py-6 text-base text-muted-foreground">
            Aún no tienes citas anteriores.
          </p>
        ) : (
          <ul className="mt-3 flex flex-col gap-1">
            {past.map((row) => (
              <AppointmentRow key={row.id} row={row} muted />
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
