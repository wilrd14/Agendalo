"use client";

import { useState } from "react";
import { useSupabaseBrowser } from "@/lib/use-supabase-browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { Pencil, Trash2, Plus, Lock, UserCheck, UserX, Clock } from "lucide-react";
import Link from "next/link";
import { EMPLOYEE_LIMITS, PLAN_NAMES, type BusinessPlan } from "@/lib/plans";
import EmployeeScheduleDialog, {
  type ScheduleRow,
} from "@/components/employees/employee-schedule-dialog";

/** Fila de availability de un empleado (horario propio). */
export interface EmployeeScheduleRow extends ScheduleRow {
  employee_id: string;
}

interface Employee {
  id: string;
  business_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  specialty: string | null;
  is_active: boolean;
}

interface EmployeeForm {
  name: string;
  email: string;
  phone: string;
  specialty: string;
}

const initialForm: EmployeeForm = {
  name: "",
  email: "",
  phone: "",
  specialty: "",
};

/** Mensaje al intentar pasar del límite del plan. */
export function employeeLimitMessage(plan: BusinessPlan, limit: number): string {
  if (plan === "pro") return `Alcanzaste el límite de ${limit} empleados del plan Pro.`;
  if (plan === "basic") {
    return `El plan Basic permite ${limit} empleado. Cambia a Pro para tener hasta ${EMPLOYEE_LIMITS.pro}.`;
  }
  return `Sin plan activo puedes tener ${limit} empleado. Elige un plan en Facturación.`;
}

export default function EmployeesManager({
  businessId,
  initialEmployees,
  plan,
  initialSchedules = [],
  businessSchedule = [],
}: {
  businessId: string;
  initialEmployees: Employee[];
  /** Plan vigente del negocio (null = sin plan vigente). */
  plan: BusinessPlan;
  /** Filas de horario propio de los empleados (employee_id no nulo). */
  initialSchedules?: EmployeeScheduleRow[];
  /** Horario del negocio (filas sin employee_id). */
  businessSchedule?: ScheduleRow[];
}) {
  const supabase = useSupabaseBrowser();
  const [employees, setEmployees] = useState<Employee[]>(initialEmployees);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [form, setForm] = useState<EmployeeForm>(initialForm);
  const [loading, setLoading] = useState(false);
  const [schedules, setSchedules] = useState<EmployeeScheduleRow[]>(initialSchedules);
  const [scheduleFor, setScheduleFor] = useState<Employee | null>(null);
  const isPro = plan === "pro";
  const ownRowsOf = (employeeId: string) =>
    schedules.filter((r) => r.employee_id === employeeId);

  // Sin plan vigente se aplica el límite de Basic para no bloquear al
  // negocio que aún no elige plan.
  const limit = EMPLOYEE_LIMITS[plan === "pro" ? "pro" : "basic"];
  const atLimit = employees.length >= limit && !editing;
  /** P. ej. bajó de Pro a Basic con más empleados de los que permite. */
  const overLimit = employees.length > limit;

  const openCreate = () => {
    if (atLimit) {
      toast.error(employeeLimitMessage(plan, limit));
      return;
    }
    setEditing(null);
    setForm(initialForm);
    setOpen(true);
  };

  const openEdit = (employee: Employee) => {
    setEditing(employee);
    setForm({
      name: employee.name,
      email: employee.email ?? "",
      phone: employee.phone ?? "",
      specialty: employee.specialty ?? "",
    });
    setOpen(true);
  };

  const handleSubmit = async () => {
    setLoading(true);
    try {
      if (editing) {
        const { error } = await supabase
          .from("employees")
          .update({
            name: form.name,
            email: form.email || null,
            phone: form.phone || null,
            specialty: form.specialty || null,
          })
          .eq("id", editing.id);

        if (error) throw error;
        setEmployees((prev) =>
          prev.map((e) =>
            e.id === editing.id
              ? {
                  ...e,
                  name: form.name,
                  email: form.email || null,
                  phone: form.phone || null,
                  specialty: form.specialty || null,
                }
              : e
          )
        );
        toast.success("Empleado actualizado");
      } else {
        if (employees.length >= limit) {
          toast.error(employeeLimitMessage(plan, limit));
          setLoading(false);
          return;
        }
        const { data, error } = await supabase
          .from("employees")
          .insert({
            business_id: businessId,
            name: form.name,
            email: form.email || null,
            phone: form.phone || null,
            specialty: form.specialty || null,
          })
          .select()
          .single();

        if (error) throw error;
        setEmployees((prev) => [...prev, data]);
        toast.success("Empleado creado");
      }
      setOpen(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Error al guardar empleado";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (employee: Employee) => {
    const confirmed = window.confirm(`¿Eliminar al empleado "${employee.name}"?`);
    if (!confirmed) return;

    try {
      const { error } = await supabase
        .from("employees")
        .delete()
        .eq("id", employee.id);

      if (error) throw error;
      setEmployees((prev) => prev.filter((e) => e.id !== employee.id));
      toast.success("Empleado eliminado");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Error al eliminar empleado";
      toast.error(message);
    }
  };

  const handleToggleActive = async (employee: Employee) => {
    const next = !employee.is_active;
    try {
      const { error } = await supabase
        .from("employees")
        .update({ is_active: next })
        .eq("id", employee.id);

      if (error) throw error;
      setEmployees((prev) =>
        prev.map((e) => (e.id === employee.id ? { ...e, is_active: next } : e))
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "Error al actualizar empleado";
      toast.error(message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          {plan ? (
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-display text-5xl tabular">
                {employees.length}
                <span className="text-muted-foreground"> de {limit}</span>
              </span>{" "}
              <span className="text-sm text-muted-foreground">
                empleados · plan {PLAN_NAMES[plan]}
              </span>
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              <span className="font-semibold text-foreground">Sin plan activo:</span>{" "}
              elige uno en{" "}
              <Link href="/billing" className="font-semibold text-foreground underline">
                Facturación
              </Link>
              .
            </p>
          )}
          {overLimit ? (
            <p role="status" className="mt-2 max-w-[62ch] border-l-4 border-destructive pl-3 text-sm text-foreground">
              Tienes {employees.length} empleados y{" "}
              {plan ? `el plan ${PLAN_NAMES[plan]} permite` : "sin plan activo se permite"}{" "}
              {limit}. No puedes añadir más: desactiva o elimina los que sobren{plan !== "pro" ? (
                <>
                  , o{" "}
                  <Link href="/billing" className="font-semibold underline">
                    cambia a Pro
                  </Link>
                </>
              ) : null}
              .
            </p>
          ) : (
            plan !== "pro" && employees.length >= limit && (
              <p className="mt-2 text-sm text-muted-foreground">
                Pro permite hasta {EMPLOYEE_LIMITS.pro}, con horarios propios por persona.{" "}
                <Link href="/billing" className="font-semibold text-foreground underline">
                  Ver plan Pro
                </Link>
              </p>
            )
          )}
        </div>
        <Button
          onClick={openCreate}
          disabled={atLimit}
          className="shrink-0"
          aria-describedby={atLimit ? "emp-limit-reason" : undefined}
        >
          {atLimit ? <Lock className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          Nuevo empleado
        </Button>
      </div>
      {atLimit && (
        <p id="emp-limit-reason" className="sr-only">
          {employeeLimitMessage(plan, limit)}
        </p>
      )}

      {employees.length === 0 ? (
        <div className="border border-dashed border-input bg-card px-6 py-12 text-center">
          <p className="text-[15px] text-muted-foreground">
            Aún no tienes empleados registrados.
          </p>
          <Button onClick={openCreate} variant="outline" className="mt-5">
            <Plus className="h-4 w-4" /> Crear empleado
          </Button>
        </div>
      ) : (
        <div className="bg-card">
          <div
            aria-hidden="true"
            className="hidden md:grid grid-cols-[minmax(0,1fr)_12rem_10rem] gap-4 border-b border-foreground px-4 py-2 text-xs text-muted-foreground"
          >
            <span>Persona</span>
            <span>Teléfono</span>
            <span className="text-right">Acciones</span>
          </div>
          <ul aria-label="Empleados">
            {employees.map((employee) => (
              <li
                key={employee.id}
                className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-border px-4 py-3 last:border-b-0 md:grid-cols-[minmax(0,1fr)_12rem_10rem] ${
                  employee.is_active ? "" : "bg-tone-1/60"
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`flex size-10 shrink-0 items-center justify-center font-display text-xl ${
                      employee.is_active ? "bg-ink text-paper" : "bg-tone-2 text-muted-foreground"
                    }`}
                  >
                    {employee.name.trim().charAt(0) || "?"}
                  </span>
                  <div className="min-w-0">
                    <div className="flex min-w-0 items-center gap-2">
                      <h3
                        className={`truncate font-semibold ${
                          employee.is_active ? "text-foreground" : "text-muted-foreground"
                        }`}
                      >
                        {employee.name}
                      </h3>
                      {!employee.is_active && (
                        <Badge variant="outline" className="flex-none border-input text-muted-foreground">
                          Inactivo
                        </Badge>
                      )}
                    </div>
                    <p className="truncate text-sm text-muted-foreground">
                      {employee.specialty || employee.email || "Sin especialidad"}
                      {" · "}
                      {isPro && ownRowsOf(employee.id).length > 0
                        ? "Horario propio"
                        : "Horario del negocio"}
                    </p>
                  </div>
                </div>

                <div className="col-span-2 text-sm tabular text-muted-foreground md:col-span-1 md:text-foreground">
                  <span className="md:hidden">Tel. </span>
                  {employee.phone || <span className="text-muted-foreground">—</span>}
                </div>

                <div className="col-span-2 -mr-2 flex items-center justify-end gap-0.5 md:col-span-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    title={employee.is_active ? "Desactivar" : "Activar"}
                    aria-label={`${employee.is_active ? "Desactivar" : "Activar"} a ${employee.name}`}
                    onClick={() => handleToggleActive(employee)}
                  >
                    {employee.is_active ? (
                      <UserCheck className="h-4 w-4" />
                    ) : (
                      <UserX className="h-4 w-4" />
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title={isPro ? "Horario" : "Horario (Plan Pro)"}
                    aria-label={`Horario de ${employee.name}`}
                    onClick={() => setScheduleFor(employee)}
                  >
                    <Clock className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Editar"
                    aria-label={`Editar a ${employee.name}`}
                    onClick={() => openEdit(employee)}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Eliminar"
                    aria-label={`Eliminar a ${employee.name}`}
                    onClick={() => handleDelete(employee)}
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {scheduleFor && (
        <EmployeeScheduleDialog
          key={scheduleFor.id}
          open
          onOpenChange={(next) => {
            if (!next) setScheduleFor(null);
          }}
          employee={scheduleFor}
          isPro={isPro}
          ownRows={ownRowsOf(scheduleFor.id)}
          businessRows={businessSchedule}
          onSaved={(rows) => {
            const id = scheduleFor.id;
            setSchedules((prev) => [
              ...prev.filter((r) => r.employee_id !== id),
              ...rows.map((r) => ({ ...r, employee_id: id })),
            ]);
          }}
        />
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-3xl">
              {editing ? "Editar empleado" : "Nuevo empleado"}
            </DialogTitle>
            <DialogDescription>
              Completa la información del empleado.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="emp-name">Nombre completo *</Label>
              <Input
                id="emp-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Ej: Juan Pérez"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="emp-specialty">Especialidad</Label>
              <Input
                id="emp-specialty"
                value={form.specialty}
                onChange={(e) => setForm({ ...form, specialty: e.target.value })}
                placeholder="Ej: Estilista, Barbero, Manicurista"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="emp-email">Email</Label>
              <Input
                id="emp-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="juan@ejemplo.com"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="emp-phone">Teléfono</Label>
              <Input
                id="emp-phone"
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="809-000-0000"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={loading || !form.name}
            >
              {loading ? "Guardando..." : editing ? "Guardar cambios" : "Crear"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
