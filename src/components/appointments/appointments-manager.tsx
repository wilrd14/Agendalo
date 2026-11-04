"use client";

import { useState } from "react";
import { useSupabaseBrowser } from "@/lib/use-supabase-browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DepositTag, StatusTag, shortTime } from "@/components/appointments/status-tag";
import { toast } from "sonner";
import { addDays, format } from "date-fns";
import { es } from "date-fns/locale";
import { Check, X, CheckCheck, DollarSign, Banknote, Search } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";

type AppointmentStatus = "pending" | "confirmed" | "cancelled" | "completed";

interface Service {
  id: string;
  name: string;
  price: number;
  currency: string;
}

interface Client {
  id: string;
  full_name: string;
  email: string;
}

type DepositStatus = "unpaid" | "paid" | "refunded";

interface Appointment {
  id: string;
  business_id: string;
  service_id: string;
  client_id: string;
  date: string;
  start_time: string;
  end_time: string;
  status: AppointmentStatus;
  notes: string | null;
  services: Service | null;
  users: Client | null;
  deposit_amount: number | null;
  deposit_status: DepositStatus | null;
}

// La forma visual de cada estado vive en StatusTag (status-tag.tsx).
const statusConfig: Record<AppointmentStatus, { label: string }> = {
  pending: { label: "Pendiente" },
  confirmed: { label: "Confirmada" },
  cancelled: { label: "Cancelada" },
  completed: { label: "Completada" },
};

const statusOrder: AppointmentStatus[] = [
  "pending",
  "confirmed",
  "completed",
  "cancelled",
];

export default function AppointmentsManager({
  initialAppointments,
  today,
  publicUrl,
}: {
  initialAppointments: Appointment[];
  /** "YYYY-MM-DD" en la zona horaria del negocio; si falta, se usa la del navegador. */
  today?: string;
  /** Ruta de la página pública de reservas, para el estado vacío. */
  publicUrl?: string;
}) {
  const supabase = useSupabaseBrowser();
  const [appointments, setAppointments] = useState<Appointment[]>(
    initialAppointments
  );
  const [filter, setFilter] = useState<"all" | AppointmentStatus>("all");
  const [search, setSearch] = useState("");

  const updateStatus = async (
    appointment: Appointment,
    status: AppointmentStatus
  ) => {
    try {
      const { error } = await supabase
        .from("appointments")
        .update({ status })
        .eq("id", appointment.id);

      if (error) throw error;
      setAppointments((prev) =>
        prev.map((a) => (a.id === appointment.id ? { ...a, status } : a))
      );
      toast.success(`Cita ${statusConfig[status].label.toLowerCase()}`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al actualizar cita";
      toast.error(message);
    }
  };

  // QA-5: the "refunded" deposit status was previously unreachable — there
  // was no UI action to set it, only 'unpaid' -> 'paid' via the online
  // deposit flow. This is a manual action (not automatic on cancel) since
  // the actual refund happens outside Agendalo (PayPal dashboard); we just
  // let the owner record that it happened.
  const markDepositRefunded = async (appointment: Appointment) => {
    const confirmed = window.confirm(
      "¿Confirmas que ya reembolsaste el depósito de esta cita por PayPal? Esto solo actualiza el registro, no procesa el reembolso."
    );
    if (!confirmed) return;

    try {
      const { error } = await supabase
        .from("appointments")
        .update({ deposit_status: "refunded" })
        .eq("id", appointment.id);

      if (error) throw error;
      setAppointments((prev) =>
        prev.map((a) =>
          a.id === appointment.id ? { ...a, deposit_status: "refunded" } : a
        )
      );
      toast.success("Depósito marcado como reembolsado");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al actualizar el depósito";
      toast.error(message);
    }
  };

  const registerPayment = async (appointment: Appointment) => {
    const price = Number(appointment.services?.price);
    if (!price && price !== 0) {
      toast.error("Este servicio no tiene un precio definido");
      return;
    }
    const amount = window.prompt(
      `Monto del pago en ${appointment.services?.currency ?? "DOP"}?`,
      String(price)
    );
    if (!amount) return;

    const parsedAmount = Number(amount);
    if (Number.isNaN(parsedAmount) || parsedAmount < 0) {
      toast.error("Monto inválido");
      return;
    }

    try {
      const { error } = await supabase.from("payments").insert({
        business_id: appointment.business_id,
        appointment_id: appointment.id,
        amount: parsedAmount,
        currency: appointment.services?.currency ?? "DOP",
        method: "transfer",
        status: "completed",
      });

      if (error) throw error;
      toast.success("Pago registrado correctamente");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al registrar pago";
      toast.error(message);
    }
  };

  const filtered = appointments
    .filter((a) => (filter === "all" ? true : a.status === filter))
    .filter((a) => {
      if (!search) return true;
      const q = search.toLowerCase();
      return (
      a.users?.full_name?.toLowerCase().includes(q) ||
      a.users?.email?.toLowerCase().includes(q) ||
        a.services?.name?.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      // Sort by date & time, pending/confirmed first
      const aKey = `${a.date} ${a.start_time}`;
      const bKey = `${b.date} ${b.start_time}`;
      return aKey.localeCompare(bKey);
    });

  // Cuentas por estado: siguen a la búsqueda para que cada filtro diga la verdad.
  const searched = appointments.filter((a) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      a.users?.full_name?.toLowerCase().includes(q) ||
      a.users?.email?.toLowerCase().includes(q) ||
      a.services?.name?.toLowerCase().includes(q)
    );
  });
  const countFor = (status: "all" | AppointmentStatus) =>
    status === "all"
      ? searched.length
      : searched.filter((a) => a.status === status).length;
  const pendingCount = countFor("pending");

  const todayIso = today ?? format(new Date(), "yyyy-MM-dd");
  const tomorrowIso = format(
    addDays(new Date(todayIso + "T00:00:00"), 1),
    "yyyy-MM-dd"
  );
  const dayHeading = (date: string) => {
    const long = format(new Date(date + "T00:00:00"), "EEEE d 'de' MMMM yyyy", {
      locale: es,
    });
    if (date === todayIso) return `Hoy · ${long}`;
    if (date === tomorrowIso) return `Mañana · ${long}`;
    return long;
  };

  // Agrupa por día manteniendo el orden de la lista.
  const groups: { date: string; items: Appointment[] }[] = [];
  for (const appointment of filtered) {
    const last = groups[groups.length - 1];
    if (last && last.date === appointment.date) last.items.push(appointment);
    else groups.push({ date: appointment.date, items: [appointment] });
  }

  const filterOptions: { value: "all" | AppointmentStatus; label: string }[] = [
    { value: "all", label: "Todas" },
    ...statusOrder.map((status) => ({
      value: status,
      label: statusConfig[status].label,
    })),
  ];

  // 40px de alto en el teléfono (dedo), 32px en escritorio (lista densa).
  const actionSize = "h-10 md:h-8 md:px-3 md:text-[0.8rem]";

  return (
    <div className="space-y-6">
      {/* Filtros */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div
          role="group"
          aria-label="Filtrar por estado"
          className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
        >
          {filterOptions.map((option) => {
            const active = filter === option.value;
            return (
              <Button
                key={option.value}
                variant={active ? "default" : "secondary"}
                size="sm"
                aria-pressed={active}
                onClick={() => setFilter(option.value)}
                className="h-9 shrink-0"
              >
                {option.label}
                <span
                  aria-hidden
                  className={cn(
                    "tabular font-normal",
                    active ? "text-primary-foreground/80" : "text-muted-foreground"
                  )}
                >
                  {countFor(option.value)}
                </span>
              </Button>
            );
          })}
        </div>
        <div className="relative md:w-72">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label="Buscar cliente o servicio"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar cliente o servicio..."
            className="pl-9"
          />
        </div>
      </div>

      {appointments.length > 0 && filtered.length > 0 && (
        <p className="text-sm text-muted-foreground tabular" aria-live="polite">
          {filtered.length === 1 ? "1 cita" : `${filtered.length} citas`}
          {filter === "all" && pendingCount > 0 && (
            <>
              {" · "}
              <span className="marker font-semibold">
                {pendingCount} por confirmar
              </span>
            </>
          )}
        </p>
      )}

      {/* Lista de citas */}
      {filtered.length === 0 ? (
        <div className="bg-card px-6 py-10">
          {search || filter !== "all" ? (
            <>
              <p className="text-lg font-semibold">
                No hay citas que coincidan con tu búsqueda.
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Prueba con otro nombre o cambia el filtro de estado.
              </p>
              <Button
                variant="outline"
                className="mt-5"
                onClick={() => {
                  setFilter("all");
                  setSearch("");
                }}
              >
                Quitar filtros
              </Button>
            </>
          ) : (
            <>
              <p className="font-display text-4xl">Aún no tienes citas</p>
              <p className="mt-3 max-w-prose text-sm text-muted-foreground">
                Cuando tus clientes reserven, aparecerán aquí para que las
                confirmes.
              </p>
              {publicUrl && (
                <Link
                  href={publicUrl}
                  target="_blank"
                  className="mt-5 inline-block text-sm font-semibold underline"
                >
                  Abrir mi página de reservas
                </Link>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="space-y-8">
          {groups.map((group) => {
            const pastDay = group.date < todayIso;
            return (
              <section key={group.date} aria-label={dayHeading(group.date)}>
                <h3
                  className={cn(
                    "border-b pb-2 text-sm font-semibold first-letter:uppercase",
                    pastDay
                      ? "border-border text-muted-foreground"
                      : "border-foreground text-foreground"
                  )}
                >
                  {dayHeading(group.date)}
                </h3>
                <ul className="divide-y divide-border">
                  {group.items.map((appointment) => {
                    const isPending = appointment.status === "pending";
                    const isActive =
                      appointment.status === "pending" ||
                      appointment.status === "confirmed";
                    const dim = pastDay || appointment.status === "cancelled";

                    return (
                      <li
                        key={appointment.id}
                        className={cn(
                          "grid gap-x-6 gap-y-3 py-4 md:grid-cols-[6.5rem_minmax(0,1fr)_auto] md:items-start",
                          dim && "text-muted-foreground"
                        )}
                      >
                        <p className="tabular">
                          <span
                            className={cn(
                              "font-semibold",
                              !dim && "text-foreground"
                            )}
                          >
                            {shortTime(appointment.start_time)}
                          </span>
                          <span className="text-muted-foreground">
                            {" – "}
                            {shortTime(appointment.end_time)}
                          </span>
                        </p>

                        <div className="min-w-0 space-y-1.5">
                          <p
                            className={cn(
                              "font-semibold [overflow-wrap:anywhere]",
                              !dim && "text-foreground"
                            )}
                          >
                            {appointment.services?.name ?? "Servicio"}
                          </p>
                          <p className="text-sm [overflow-wrap:anywhere]">
                            <span className={cn(!dim && "text-foreground")}>
                              {appointment.users?.full_name ?? "Cliente"}
                            </span>
                            {appointment.users?.email && (
                              <span className="text-muted-foreground">
                                {" · "}
                                {appointment.users.email}
                              </span>
                            )}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <StatusTag status={appointment.status} />
                            {appointment.deposit_amount != null &&
                              appointment.deposit_amount > 0 &&
                              appointment.deposit_status && (
                                <DepositTag status={appointment.deposit_status} />
                              )}
                          </div>
                          {appointment.notes && (
                            <p className="bg-muted px-3 py-2 text-sm text-foreground">
                              <span className="font-semibold">Nota: </span>
                              {appointment.notes}
                            </p>
                          )}
                        </div>

                        {/* Acciones */}
                        <div className="flex flex-wrap gap-2 md:max-w-[22rem] md:justify-end">
                          {isActive && (
                            <>
                              {isPending && (
                                <Button
                                  variant="ink"
                                  className={cn(actionSize, "flex-1 md:flex-none")}
                                  onClick={() =>
                                    updateStatus(appointment, "confirmed")
                                  }
                                >
                                  <Check className="mr-1 h-4 w-4" /> Confirmar
                                </Button>
                              )}
                              {appointment.status === "confirmed" && (
                                <Button
                                  variant="outline"
                                  className={cn(actionSize, "flex-1 md:flex-none")}
                                  onClick={() =>
                                    updateStatus(appointment, "completed")
                                  }
                                >
                                  <CheckCheck className="mr-1 h-4 w-4" /> Completar
                                </Button>
                              )}
                              <Button
                                variant="ghost"
                                className={cn(
                                  actionSize,
                                  "text-destructive hover:text-destructive"
                                )}
                                onClick={() =>
                                  updateStatus(appointment, "cancelled")
                                }
                              >
                                <X className="mr-1 h-4 w-4" /> Cancelar
                              </Button>
                            </>
                          )}
                          {appointment.status === "completed" && (
                            <Button
                              variant="outline"
                              className={cn(actionSize, "flex-1 md:flex-none")}
                              onClick={() => registerPayment(appointment)}
                            >
                              <DollarSign className="mr-1 h-4 w-4" /> Registrar pago
                            </Button>
                          )}
                          {appointment.status === "cancelled" &&
                            appointment.deposit_status === "paid" && (
                              <Button
                                variant="outline"
                                className={cn(actionSize, "flex-1 md:flex-none")}
                                onClick={() => markDepositRefunded(appointment)}
                              >
                                <Banknote className="mr-1 h-4 w-4" /> Marcar depósito
                                como reembolsado
                              </Button>
                            )}
                          {appointment.status !== "pending" &&
                            appointment.status !== "confirmed" && (
                              <Button
                                variant="ghost"
                                onClick={() =>
                                  updateStatus(appointment, "pending")
                                }
                                className={cn(actionSize, "flex-1 md:flex-none")}
                              >
                                Reactivar como pendiente
                              </Button>
                            )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
