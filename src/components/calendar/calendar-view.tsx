"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  StatusTag,
  isAppointmentStatus,
  shortTime,
  statusLabel,
} from "@/components/appointments/status-tag";
import { addDays, addWeeks, format, isSameDay, startOfWeek } from "date-fns";
import { es } from "date-fns/locale";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

interface Appointment {
  id: string;
  date: string;
  start_time: string;
  end_time: string;
  status: string;
  services: { name: string } | null;
  client_contact_name: string | null;
}

/** Forma del bloque de cita: el estado se lee por el marco, no por el color. */
const blockShape: Record<string, string> = {
  pending: "bg-card border border-dashed border-foreground/70",
  confirmed: "bg-card border border-foreground",
  completed: "bg-tone-1 border border-transparent",
  cancelled: "border border-transparent line-through",
};

export default function CalendarView({
  initialAppointments,
  today,
  nowTime,
}: {
  initialAppointments: Appointment[];
  /** "YYYY-MM-DD" en la zona horaria del negocio (calculado en el servidor). */
  today?: string;
  /** "HH:MM" en la zona horaria del negocio. */
  nowTime?: string;
}) {
  // Se recibe "hoy" del servidor para que el render del servidor y el del
  // navegador coincidan (el servidor corre en UTC).
  const [fallbackNow] = useState(() => new Date());
  const nowDate = today ?? format(fallbackNow, "yyyy-MM-dd");
  const currentTime = nowTime ?? format(fallbackNow, "HH:mm");
  const todayDate = new Date(nowDate + "T00:00:00");
  const [weekStart, setWeekStart] = useState(() =>
    startOfWeek(todayDate, { weekStartsOn: 1 })
  );

  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const weekEnd = days[6];
  const isCurrentWeek = days.some((d) => isSameDay(d, todayDate));

  const byDate = new Map<string, Appointment[]>();
  for (const appt of initialAppointments) {
    const list = byDate.get(appt.date) ?? [];
    list.push(appt);
    byDate.set(appt.date, list);
  }
  for (const list of byDate.values()) {
    list.sort((a, b) => a.start_time.localeCompare(b.start_time));
  }

  const isPast = (appt: Appointment) =>
    appt.date < nowDate ||
    (appt.date === nowDate && shortTime(appt.end_time) <= currentTime);

  const weekCount = days.reduce(
    (sum, d) =>
      sum +
      (byDate.get(format(d, "yyyy-MM-dd")) ?? []).filter(
        (a) => a.status !== "cancelled"
      ).length,
    0
  );

  const rangeLabel =
    weekStart.getMonth() === weekEnd.getMonth()
    ? `${format(weekStart, "d")} – ${format(weekEnd, "d 'de' MMMM yyyy", { locale: es })}`
    : `${format(weekStart, "d 'de' MMM", { locale: es })} – ${format(weekEnd, "d 'de' MMM yyyy", { locale: es })}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Semana anterior"
            onClick={() => setWeekStart((w) => addWeeks(w, -1))}
          >
            <ChevronLeft className="h-5 w-5" />
          </Button>
          <h2
            className="min-w-0 text-lg font-semibold text-foreground tabular"
            aria-live="polite"
          >
            {rangeLabel}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Semana siguiente"
            onClick={() => setWeekStart((w) => addWeeks(w, 1))}
          >
            <ChevronRight className="h-5 w-5" />
          </Button>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-sm text-muted-foreground tabular">
            {weekCount === 1 ? "1 cita" : `${weekCount} citas`} esta semana
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={isCurrentWeek}
            onClick={() => setWeekStart(startOfWeek(todayDate, { weekStartsOn: 1 }))}
          >
            Hoy
          </Button>
        </div>
      </div>

      {/* Siete columnas idénticas que se leen de un barrido; en móvil, una lista por día */}
      <ol className="grid grid-cols-1 gap-px bg-border lg:grid-cols-7">
        {days.map((day) => {
          const key = format(day, "yyyy-MM-dd");
          const dayAppts = byDate.get(key) ?? [];
          const today = key === nowDate;
          return (
            <li
              key={key}
              aria-current={today ? "date" : undefined}
              className="flex min-w-0 flex-col bg-background lg:min-h-80"
            >
              <div
                className={cn(
                  "flex items-baseline gap-2 px-3 py-2 lg:flex-col lg:items-start lg:gap-0",
                  today ? "bg-foreground text-background" : "bg-muted text-foreground"
                )}
              >
                <span className="text-sm font-semibold first-letter:uppercase">
                  {format(day, "EEE", { locale: es })}
                  {today && <span className="lg:hidden"> · hoy</span>}
                </span>
                <span className="font-display text-3xl tabular lg:text-4xl">
                  {format(day, "d")}
                </span>
                {today && (
                  <span className="hidden text-xs font-semibold lg:block">Hoy</span>
                )}
              </div>

              {dayAppts.length === 0 ? (
                <p className="px-3 py-3 text-sm text-muted-foreground">Sin citas</p>
              ) : (
                <ul className="flex flex-col gap-1.5 p-1.5">
                  {dayAppts.map((appt) => {
                    const past = isPast(appt);
                    return (
                      <li
                        key={appt.id}
                        className={cn(
                          "min-w-0 px-2.5 py-2",
                          blockShape[appt.status] ?? "bg-card",
                          past || appt.status === "cancelled"
                            ? "text-muted-foreground"
                            : "text-foreground",
                          // Lo pasado se apaga en tono; lo que viene queda en tinta plena.
                          past && "border-foreground/25"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 lg:block">
                          <p className="text-sm font-semibold tabular">
                            {shortTime(appt.start_time)}
                            <span className="font-normal text-muted-foreground">
                              {" – "}
                              {shortTime(appt.end_time)}
                            </span>
                          </p>
                          <StatusTag status={appt.status} className="lg:hidden" />
                        </div>
                        <p className="mt-0.5 truncate text-sm font-medium">
                          {appt.services?.name ?? "Servicio"}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {appt.client_contact_name?.trim() || "Cliente"}
                        </p>
                        <p className="mt-1 hidden text-xs text-muted-foreground lg:block">
                          {isAppointmentStatus(appt.status)
                            ? statusLabel[appt.status]
                            : appt.status}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ol>

      <p className="text-xs text-muted-foreground">
        Marco discontinuo: pendiente de confirmar · Marco sólido: confirmada ·
        Fondo gris: completada · Tachada: cancelada. Lo que ya pasó se ve más claro.
      </p>
    </div>
  );
}
