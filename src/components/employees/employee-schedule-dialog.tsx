"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ProTag } from "@/components/settings/settings-section";
import {
  SCHEDULE_DAYS,
  TIME_OPTIONS,
  validateScheduleWindows,
  weekToWindows,
  windowsToWeek,
  type ScheduleWindow,
  type TimeRange,
  type WeekSchedule,
} from "@/lib/employee-schedule";

export interface ScheduleRow {
  day_of_week: number;
  start_time: string;
  end_time: string;
}

const DEFAULT_RANGE: TimeRange = { start: "09:00", end: "18:00" };

const selectClass =
  "h-10 w-[5.5rem] border border-input bg-card px-2 text-base tabular text-foreground disabled:cursor-not-allowed disabled:opacity-50";

/**
 * Horario de un empleado: «Usa el horario del negocio» (por defecto) o un
 * horario propio con franjas por día (Pro). Guarda con POST
 * /api/employees/schedule, que verifica el negocio y el plan.
 */
export default function EmployeeScheduleDialog({
  open,
  onOpenChange,
  employee,
  isPro,
  ownRows,
  businessRows,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee: { id: string; name: string };
  isPro: boolean;
  /** Filas propias del empleado (vacío = usa el horario del negocio). */
  ownRows: ScheduleRow[];
  /** Horario del negocio, para partir de él al personalizar. */
  businessRows: ScheduleRow[];
  onSaved: (rows: ScheduleWindow[]) => void;
}) {
  const hasOwn = ownRows.length > 0;
  const [custom, setCustom] = useState(hasOwn);
  const [week, setWeek] = useState<WeekSchedule>(() =>
    windowsToWeek(hasOwn ? ownRows : businessRows)
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const businessWeek = windowsToWeek(businessRows);
  const canEdit = custom && isPro;

  const setDay = (day: number, ranges: TimeRange[]) => {
    setError(null);
    setWeek((prev) => ({ ...prev, [day]: ranges }));
  };

  const toggleDay = (day: number) => {
    const current = week[day] ?? [];
    if (current.length > 0) {
      setDay(day, []);
    } else {
      const fromBusiness = businessWeek[day] ?? [];
      setDay(day, fromBusiness.length > 0 ? fromBusiness : [DEFAULT_RANGE]);
    }
  };

  const updateRange = (day: number, index: number, field: keyof TimeRange, value: string) => {
    setDay(
      day,
      (week[day] ?? []).map((r, i) => (i === index ? { ...r, [field]: value } : r))
    );
  };

  const addRange = (day: number) => {
    const ranges = week[day] ?? [];
    const last = ranges[ranges.length - 1];
    // La franja nueva empieza una hora después de la última (p. ej. tras el almuerzo).
    const next =
      last && TIME_OPTIONS.indexOf(last.end) + 4 < TIME_OPTIONS.length
        ? {
            start: TIME_OPTIONS[TIME_OPTIONS.indexOf(last.end) + 4],
            end: TIME_OPTIONS[Math.min(TIME_OPTIONS.indexOf(last.end) + 20, TIME_OPTIONS.length - 1)],
          }
        : DEFAULT_RANGE;
    setDay(day, [...ranges, next]);
  };

  const removeRange = (day: number, index: number) => {
    setDay(
      day,
      (week[day] ?? []).filter((_, i) => i !== index)
    );
  };

  const handleSave = async () => {
    const windows = custom ? weekToWindows(week) : null;
    if (windows) {
      const problem = validateScheduleWindows(windows);
      if (problem) {
        setError(problem);
        return;
      }
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/employees/schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeId: employee.id, windows }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error ?? "No se pudo guardar el horario.");
      }
      onSaved(windows ?? []);
      toast.success(
        windows ? `Horario de ${employee.name} guardado` : `${employee.name} usa el horario del negocio`
      );
      onOpenChange(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : "No se pudo guardar el horario.";
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  // Sin Pro solo se puede volver al horario del negocio (si quedó uno propio
  // de cuando era Pro) o cerrar.
  const saveDisabled = saving || (!isPro && (custom || !hasOwn));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="font-display text-3xl">Horario de {employee.name}</DialogTitle>
          <DialogDescription>
            Los días y horas en que se puede reservar con esta persona.
          </DialogDescription>
        </DialogHeader>

        <fieldset className="space-y-1">
          <legend className="sr-only">Tipo de horario</legend>
          <label className="flex cursor-pointer items-start gap-3 bg-tone-1 px-4 py-3">
            <input
              type="radio"
              name={`schedule-mode-${employee.id}`}
              checked={!custom}
              onChange={() => {
                setCustom(false);
                setError(null);
              }}
              className="mt-1 size-4 shrink-0 accent-primary"
            />
            <span>
              <span className="block font-semibold text-foreground">Usa el horario del negocio</span>
              <span className="block text-sm text-muted-foreground">
                El de Configuración. Si lo cambias, cambia también para esta persona.
              </span>
            </span>
          </label>
          <label
            className={`flex items-start gap-3 bg-tone-1 px-4 py-3 ${
              isPro ? "cursor-pointer" : "cursor-not-allowed"
            }`}
          >
            <input
              type="radio"
              name={`schedule-mode-${employee.id}`}
              checked={custom}
              disabled={!isPro}
              onChange={() => {
                setCustom(true);
                setError(null);
              }}
              aria-describedby={!isPro ? `schedule-pro-${employee.id}` : undefined}
              className="mt-1 size-4 shrink-0 accent-primary disabled:opacity-50"
            />
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-2">
                <span className={`font-semibold ${isPro ? "text-foreground" : "text-muted-foreground"}`}>
                  Horario propio
                </span>
                {!isPro && <ProTag />}
              </span>
              {isPro ? (
                <span className="block text-sm text-muted-foreground">
                  Sus propios días y franjas. Los días sin franjas no trabaja.
                </span>
              ) : (
                <span id={`schedule-pro-${employee.id}`} className="block text-sm text-muted-foreground">
                  El horario propio por empleado es una función del plan Pro.{" "}
                  <Link href="/billing" className="font-semibold text-foreground underline">
                    Ver en Facturación
                  </Link>
                </span>
              )}
            </span>
          </label>
        </fieldset>

        {canEdit && (
          <ul aria-label="Franjas por día" className="divide-y divide-border">
            {SCHEDULE_DAYS.map((d) => {
              const ranges = week[d.value] ?? [];
              const active = ranges.length > 0;
              const checkboxId = `emp-${employee.id}-day-${d.value}`;
              return (
                <li
                  key={d.value}
                  className="grid grid-cols-[minmax(0,1fr)] gap-x-4 gap-y-2 py-3 sm:grid-cols-[8rem_minmax(0,1fr)]"
                >
                  <label htmlFor={checkboxId} className="flex min-h-10 cursor-pointer items-center gap-3">
                    <input
                      id={checkboxId}
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleDay(d.value)}
                      className="size-4 shrink-0 accent-primary"
                    />
                    <span className={`font-semibold ${active ? "text-foreground" : "text-muted-foreground"}`}>
                      {d.label}
                    </span>
                  </label>
                  {active ? (
                    <div className="space-y-2 pl-7 sm:pl-0">
                      {ranges.map((r, i) => (
                        <div key={i} className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`${d.label}, franja ${i + 1}, desde`}
                            value={r.start}
                            onChange={(e) => updateRange(d.value, i, "start", e.target.value)}
                            className={selectClass}
                          >
                            {TIME_OPTIONS.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                          <span aria-hidden="true" className="text-muted-foreground">
                            a
                          </span>
                          <select
                            aria-label={`${d.label}, franja ${i + 1}, hasta`}
                            value={r.end}
                            onChange={(e) => updateRange(d.value, i, "end", e.target.value)}
                            className={selectClass}
                          >
                            {TIME_OPTIONS.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                          {ranges.length > 1 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Quitar la franja ${i + 1} del ${d.label.toLowerCase()}`}
                              onClick={() => removeRange(d.value, i)}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      ))}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="-ml-2"
                        onClick={() => addRange(d.value)}
                      >
                        <Plus className="h-4 w-4" /> Añadir franja
                      </Button>
                    </div>
                  ) : (
                    <p className="pl-7 text-sm text-muted-foreground sm:flex sm:min-h-10 sm:items-center sm:pl-0">
                      No trabaja
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {error && (
          <p
            role="alert"
            className="border-l-4 border-destructive px-4 py-2 text-sm font-semibold text-destructive"
          >
            {error}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={handleSave} disabled={saveDisabled}>
            {saving ? "Guardando..." : "Guardar horario"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
