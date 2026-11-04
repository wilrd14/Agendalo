"use client";

import { useState } from "react";
import { useSupabaseBrowser } from "@/lib/use-supabase-browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SettingsSection } from "@/components/settings/settings-section";
import { toast } from "sonner";
import { Save } from "lucide-react";

const DAYS = [
  { value: 1, label: "Lunes" },
  { value: 2, label: "Martes" },
  { value: 3, label: "Miércoles" },
  { value: 4, label: "Jueves" },
  { value: 5, label: "Viernes" },
  { value: 6, label: "Sábado" },
  { value: 0, label: "Domingo" },
];

interface AvailabilityRow {
  id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  is_active: boolean;
  employee_id?: string;
}

type DayState = { active: boolean; start: string; end: string };

export default function AvailabilityManager({
  businessId,
  initialAvailability,
  employeeId,
}: {
  businessId: string;
  initialAvailability: AvailabilityRow[];
  employeeId?: string;
}) {
  const supabase = useSupabaseBrowser();

  const [days, setDays] = useState<Record<number, DayState>>(() => {
    const init: Record<number, DayState> = {};
    DAYS.forEach((d) => {
      const existing = initialAvailability.find(
        (a) => a.day_of_week === d.value
      );
      init[d.value] = existing
        ? {
            active: existing.is_active,
            start: existing.start_time.slice(0, 5),
            end: existing.end_time.slice(0, 5),
          }
        : { active: false, start: "09:00", end: "18:00" };
    });
    return init;
  });

  const [loading, setLoading] = useState(false);

  const toggleDay = (dayValue: number) => {
    setDays((prev) => ({
      ...prev,
      [dayValue]: { ...prev[dayValue], active: !prev[dayValue].active },
    }));
  };

  const updateDayTime = (
    dayValue: number,
    field: "start" | "end",
    value: string
  ) => {
    setDays((prev) => ({
      ...prev,
      [dayValue]: { ...prev[dayValue], [field]: value },
    }));
  };

  const handleSave = async () => {
    setLoading(true);
    try {
      // Get existing availability. Solo las filas de este horario: las de
      // cada empleado (horario propio, Pro) no se tocan desde aquí.
      const existingQuery = supabase
        .from("availability")
        .select("id, day_of_week")
        .eq("business_id", businessId);
      const { data: existing } = await (employeeId
        ? existingQuery.eq("employee_id", employeeId)
        : existingQuery.is("employee_id", null));

      const existingMap: Record<number, string> = {};
      (existing ?? []).forEach((a) => {
        existingMap[a.day_of_week] = a.id;
      });

      // For each day, either update or insert or delete
      const promises = DAYS.map(async (d) => {
        const state = days[d.value];
        const existingId = existingMap[d.value];

        if (existingId) {
          if (!state.active) {
            // Delete inactive day
            return supabase.from("availability").delete().eq("id", existingId);
          } else {
            // Update existing
            return supabase
              .from("availability")
              .update({
                start_time: state.start,
                end_time: state.end,
                is_active: true,
                employee_id: employeeId || null,
              })
              .eq("id", existingId);
          }
        } else if (state.active) {
          // Insert new
          return supabase.from("availability").insert({
            business_id: businessId,
            day_of_week: d.value,
            start_time: state.start,
            end_time: state.end,
            is_active: true,
            employee_id: employeeId || null,
          });
        }
        return null;
      });

      const results = await Promise.all(promises);
      const error = results.find((r) => r && r.error)?.error;
      if (error) throw error;

      toast.success("Horarios actualizados");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al guardar horarios";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SettingsSection
      id="availability"
      title="Horarios de atención"
      description="Los días y horas en que tus clientes pueden reservar. Un día apagado no aparece en tu página."
    >
      <ul className="-my-1 divide-y divide-border">
        {DAYS.map((d) => {
          const state = days[d.value];
          const checkboxId = `day-${d.value}`;
          return (
            <li
              key={d.value}
              className={`grid grid-cols-[minmax(0,1fr)] items-center gap-x-4 gap-y-2 py-3 first:pt-1 sm:grid-cols-[9rem_minmax(0,1fr)] ${
                state?.active ? "" : "text-muted-foreground"
              }`}
            >
              <label htmlFor={checkboxId} className="flex cursor-pointer items-center gap-3">
                <input
                  id={checkboxId}
                  type="checkbox"
                  checked={state?.active}
                  onChange={() => toggleDay(d.value)}
                  className="size-4 shrink-0 accent-primary"
                />
                <span
                  className={`font-semibold ${state?.active ? "text-foreground" : "text-muted-foreground"}`}
                >
                  {d.label}
                </span>
              </label>
              {state?.active ? (
                <div className="flex flex-wrap items-center gap-2 pl-7 sm:pl-0">
                  <Input
                    type="time"
                    aria-label={`${d.label}, desde`}
                    value={state.start}
                    onChange={(e) => updateDayTime(d.value, "start", e.target.value)}
                    className="w-32 tabular"
                  />
                  <span aria-hidden="true" className="text-muted-foreground">a</span>
                  <Input
                    type="time"
                    aria-label={`${d.label}, hasta`}
                    value={state.end}
                    onChange={(e) => updateDayTime(d.value, "end", e.target.value)}
                    className="w-32 tabular"
                  />
                </div>
              ) : (
                <p className="pl-7 text-sm sm:pl-0">Cerrado</p>
              )}
            </li>
          );
        })}
      </ul>
      <div className="border-t border-border pt-5">
        <Button onClick={handleSave} disabled={loading}>
          <Save className="h-4 w-4" />
          {loading ? "Guardando..." : "Guardar horarios"}
        </Button>
      </div>
    </SettingsSection>
  );
}
