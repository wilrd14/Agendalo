"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DepositTag, StatusTag, shortTime } from "@/components/appointments/status-tag";
import { toast } from "sonner";
import { addDays, format } from "date-fns";
import { es } from "date-fns/locale";
import { Check, X, CheckCheck, DollarSign, Banknote, Search, FileText } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/money";
import {
  balanceDue,
  canComplete,
  canReactivate,
  isFullyPaid,
  type AppointmentStatus,
  type BusinessNow,
  type DepositStatus,
} from "@/lib/appointment-rules";
import type { TransferReceiptStatus } from "@/lib/transfer-receipt";

interface Service {
  id?: string;
  name: string;
  price: number;
  currency: string;
}

interface AppointmentPayment {
  amount: number;
  currency: string;
  status: string;
  is_deposit: boolean;
  method?: string;
}

interface Appointment {
  id: string;
  business_id: string;
  service_id: string;
  date: string;
  start_time: string;
  end_time: string;
  status: AppointmentStatus;
  notes: string | null;
  services: Service | null;
  client_contact_name: string | null;
  client_contact_email: string | null;
  client_contact_phone: string | null;
  deposit_amount: number | null;
  deposit_status: DepositStatus | null;
  cancellation_reason?: string | null;
  payments?: AppointmentPayment[] | null;
  transfer_receipt_status?: TransferReceiptStatus | null;
  transfer_receipt_uploaded_at?: string | null;
  transfer_receipt_note?: string | null;
}

const receiptLabel: Record<TransferReceiptStatus, string> = {
  submitted: "Comprobante por revisar",
  accepted: "Comprobante aceptado",
  rejected: "Comprobante rechazado",
};

/** El comprobante se abre por el servidor (bucket privado, enlace firmado). */
const receiptHref = (id: string) => `/api/panel/appointments/${id}/receipt`;

type PaymentMethod = "transfer" | "cash";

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

const methodOptions: { value: PaymentMethod; label: string }[] = [
  { value: "transfer", label: "Transferencia" },
  { value: "cash", label: "Efectivo" },
];

/** Llama a la ruta del panel; devuelve el JSON o lanza el error legible. */
async function postAction(id: string, body: Record<string, unknown>) {
  const res = await fetch(`/api/panel/appointments/${id}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error || "No se pudo guardar el cambio");
  }
  return json;
}

function browserNow(): BusinessNow {
  return { date: format(new Date(), "yyyy-MM-dd"), time: format(new Date(), "HH:mm") };
}

export default function AppointmentsManager({
  initialAppointments,
  today,
  now: nowProp,
  publicUrl,
}: {
  initialAppointments: Appointment[];
  /** "YYYY-MM-DD" en la zona horaria del negocio; si falta, se usa la del navegador. */
  today?: string;
  /** Fecha y hora actuales en la zona del negocio (para Completar/Reactivar). */
  now?: BusinessNow;
  /** Ruta de la página pública de reservas, para el estado vacío. */
  publicUrl?: string;
}) {
  const [appointments, setAppointments] = useState<Appointment[]>(
    initialAppointments
  );
  const [filter, setFilter] = useState<"all" | AppointmentStatus>("all");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  // Diálogos
  const [cancelTarget, setCancelTarget] = useState<Appointment | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [refundTarget, setRefundTarget] = useState<Appointment | null>(null);
  const [payTarget, setPayTarget] = useState<Appointment | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("transfer");
  const [acceptTarget, setAcceptTarget] = useState<Appointment | null>(null);
  const [acceptRegister, setAcceptRegister] = useState(true);
  const [acceptAmount, setAcceptAmount] = useState("");
  const [rejectTarget, setRejectTarget] = useState<Appointment | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const now: BusinessNow = nowProp ?? (today ? { date: today, time: browserNow().time } : browserNow());
  const todayIso = today ?? now.date;

  const patchAppointment = (id: string, patch: Partial<Appointment>) =>
    setAppointments((prev) =>
      prev.map((a) => (a.id === id ? { ...a, ...patch } : a))
    );

  const run = async (
    appointment: Appointment,
    body: Record<string, unknown>,
    onOk: (json: Record<string, unknown>) => void
  ): Promise<boolean> => {
    setBusyId(appointment.id);
    try {
      const json = await postAction(appointment.id, body);
      onOk(json);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error al actualizar cita");
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const changeStatus = (
    appointment: Appointment,
    action: "confirm" | "complete" | "reactivate",
    status: AppointmentStatus
  ) =>
    run(appointment, { action }, (json) => {
      patchAppointment(appointment.id, {
        status,
        ...(status === "pending" ? { cancellation_reason: null } : {}),
        ...(action === "confirm" && appointment.transfer_receipt_status === "submitted"
          ? { transfer_receipt_status: "accepted" as const, transfer_receipt_note: null }
          : {}),
      });
      const label = `Cita ${statusConfig[status].label.toLowerCase()}`;
      toast.success(
        action === "confirm" && json.emailSent
          ? `${label}. Le avisamos al cliente por correo.`
          : label
      );
    });

  const openCancel = (appointment: Appointment) => {
    setCancelReason("");
    setCancelTarget(appointment);
  };

  const submitCancel = async () => {
    if (!cancelTarget) return;
    const reason = cancelReason.trim();
    const ok = await run(
      cancelTarget,
      { action: "cancel", ...(reason ? { reason } : {}) },
      (json) => {
        patchAppointment(cancelTarget.id, {
          status: "cancelled",
          cancellation_reason: reason || null,
        });
        toast.success(
          json.emailSent
            ? "Cita cancelada. Le avisamos al cliente por correo."
            : "Cita cancelada"
        );
      }
    );
    if (ok) setCancelTarget(null);
  };

  // QA-5: el reembolso ocurre fuera de Agendalo (PayPal); aquí solo se
  // registra, y el servidor también marca el pago del depósito como
  // reembolsado para que deje de sumar en ingresos.
  const submitRefund = async () => {
    if (!refundTarget) return;
    const target = refundTarget;
    const ok = await run(target, { action: "refund-deposit" }, () => {
      patchAppointment(target.id, {
        deposit_status: "refunded",
        payments: (target.payments ?? []).map((p) =>
          p.is_deposit && p.status === "completed" ? { ...p, status: "refunded" } : p
        ),
      });
      toast.success("Depósito marcado como reembolsado");
    });
    if (ok) setRefundTarget(null);
  };

  const openPayment = (appointment: Appointment) => {
    const due = balanceDue(appointment);
    setPayAmount(due > 0 ? String(due) : "");
    setPayMethod("transfer");
    setPayTarget(appointment);
  };

  const payDue = payTarget ? balanceDue(payTarget) : 0;
  const parsedPay = Number(payAmount.replace(",", "."));
  const payError = !payTarget
    ? null
    : payAmount.trim() === "" || !Number.isFinite(parsedPay) || parsedPay <= 0
      ? "Escribe un monto mayor que cero."
      : parsedPay > payDue
        ? `No puede superar el saldo pendiente (${formatMoney(payDue, payTarget.services?.currency ?? "DOP")}).`
        : null;

  const submitPayment = async () => {
    if (!payTarget || payError) return;
    const target = payTarget;
    const amount = Math.round(parsedPay * 100) / 100;
    const ok = await run(
      target,
      { action: "register-payment", amount, method: payMethod },
      (json) => {
        const payment = (json.payment as AppointmentPayment | undefined) ?? {
          amount,
          currency: target.services?.currency ?? "DOP",
          status: "completed",
          is_deposit: false,
          method: payMethod,
        };
        patchAppointment(target.id, {
          payments: [...(target.payments ?? []), payment],
        });
        toast.success("Pago registrado correctamente");
      }
    );
    if (ok) setPayTarget(null);
  };

  // Comprobante de transferencia: aceptar confirma la cita (y registra el
  // pago si el dueño lo marca); rechazar la deja pendiente y avisa al cliente.
  const openAccept = (appointment: Appointment) => {
    const due = balanceDue(appointment);
    setAcceptAmount(due > 0 ? String(due) : "");
    setAcceptRegister(due > 0);
    setAcceptTarget(appointment);
  };

  const acceptDue = acceptTarget ? balanceDue(acceptTarget) : 0;
  const parsedAccept = Number(acceptAmount.replace(",", "."));
  const acceptError =
    !acceptTarget || !acceptRegister
      ? null
      : acceptAmount.trim() === "" || !Number.isFinite(parsedAccept) || parsedAccept <= 0
        ? "Escribe un monto mayor que cero."
        : parsedAccept > acceptDue
          ? `No puede superar el saldo pendiente (${formatMoney(acceptDue, acceptTarget.services?.currency ?? "DOP")}).`
          : null;

  const submitAccept = async () => {
    if (!acceptTarget || acceptError) return;
    const target = acceptTarget;
    const amount = acceptRegister ? Math.round(parsedAccept * 100) / 100 : undefined;
    const ok = await run(
      target,
      { action: "accept-receipt", ...(amount ? { amount } : {}) },
      (json) => {
        const payment = json.payment as AppointmentPayment | null | undefined;
        patchAppointment(target.id, {
          status: "confirmed",
          transfer_receipt_status: "accepted",
          transfer_receipt_note: null,
          ...(payment ? { payments: [...(target.payments ?? []), payment] } : {}),
        });
        toast.success(
          json.emailSent
            ? "Comprobante aceptado y cita confirmada. Le avisamos al cliente por correo."
            : "Comprobante aceptado y cita confirmada"
        );
      }
    );
    if (ok) setAcceptTarget(null);
  };

  const openReject = (appointment: Appointment) => {
    setRejectReason("");
    setRejectTarget(appointment);
  };

  const submitReject = async () => {
    if (!rejectTarget) return;
    const target = rejectTarget;
    const reason = rejectReason.trim();
    const ok = await run(
      target,
      { action: "reject-receipt", ...(reason ? { reason } : {}) },
      (json) => {
        patchAppointment(target.id, {
          transfer_receipt_status: "rejected",
          transfer_receipt_note: reason || null,
        });
        toast.success(
          json.emailSent
            ? "Comprobante rechazado. Le pedimos al cliente que suba otro."
            : "Comprobante rechazado"
        );
      }
    );
    if (ok) setRejectTarget(null);
  };

  const matchesSearch = (a: Appointment) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      a.client_contact_name?.toLowerCase().includes(q) ||
      a.client_contact_email?.toLowerCase().includes(q) ||
      a.client_contact_phone?.toLowerCase().includes(q) ||
      a.services?.name?.toLowerCase().includes(q)
    );
  };

  const filtered = appointments
    .filter((a) => (filter === "all" ? true : a.status === filter))
    .filter(matchesSearch)
    .sort((a, b) => {
      const aKey = `${a.date} ${a.start_time}`;
      const bKey = `${b.date} ${b.start_time}`;
      return aKey.localeCompare(bKey);
    });

  // Cuentas por estado: siguen a la búsqueda para que cada filtro diga la verdad.
  const searched = appointments.filter(matchesSearch);
  const countFor = (status: "all" | AppointmentStatus) =>
    status === "all"
      ? searched.length
      : searched.filter((a) => a.status === status).length;
  const pendingCount = countFor("pending");
  const receiptsToReview = searched.filter(
    (a) => a.status === "pending" && a.transfer_receipt_status === "submitted"
  ).length;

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

  const describe = (a: Appointment | null) =>
    a
      ? `${a.services?.name ?? "Servicio"} · ${a.client_contact_name?.trim() || "Cliente"} · ${format(
          new Date(a.date + "T00:00:00"),
          "EEEE d 'de' MMMM",
          { locale: es }
        )}, ${shortTime(a.start_time)}`
      : "";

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
          {filter === "all" && receiptsToReview > 0 && (
            <>
              {" · "}
              <span className="font-semibold">
                {receiptsToReview === 1
                  ? "1 comprobante por revisar"
                  : `${receiptsToReview} comprobantes por revisar`}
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
                    const paid =
                      appointment.status !== "cancelled" && isFullyPaid(appointment);
                    const busy = busyId === appointment.id;
                    const receipt = appointment.transfer_receipt_status ?? null;
                    const receiptToReview = isPending && receipt === "submitted";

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
                              {appointment.client_contact_name?.trim() || "Cliente"}
                            </span>
                            {appointment.client_contact_email && (
                              <span className="text-muted-foreground">
                                {" · "}
                                {appointment.client_contact_email}
                              </span>
                            )}
                            {appointment.client_contact_phone && (
                              <span className="text-muted-foreground">
                                {" · "}
                                <a
                                  href={`tel:${appointment.client_contact_phone}`}
                                  className="tabular underline"
                                >
                                  {appointment.client_contact_phone}
                                </a>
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
                            {receipt && appointment.status !== "cancelled" && (
                              <span
                                className={cn(
                                  "inline-flex h-6 flex-none items-center gap-1 whitespace-nowrap px-2 text-xs font-semibold",
                                  receipt === "submitted"
                                    ? "marker text-foreground"
                                    : receipt === "accepted"
                                      ? "bg-muted text-foreground"
                                      : "border border-dashed border-destructive text-destructive"
                                )}
                              >
                                <FileText aria-hidden className="h-3 w-3" />
                                {receiptLabel[receipt]}
                              </span>
                            )}
                            {paid && (
                              <span className="inline-flex h-6 flex-none items-center gap-1 whitespace-nowrap border border-foreground px-2 text-xs font-semibold text-foreground">
                                <Check aria-hidden className="h-3 w-3" /> Pagado
                              </span>
                            )}
                          </div>
                          {appointment.status === "cancelled" &&
                            appointment.cancellation_reason && (
                              <p className="text-sm">
                                <span className="font-semibold">Motivo: </span>
                                {appointment.cancellation_reason}
                              </p>
                            )}
                          {receipt && (
                            <p className="text-sm">
                              <a
                                href={receiptHref(appointment.id)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold underline underline-offset-4"
                              >
                                Ver comprobante
                              </a>
                              {appointment.transfer_receipt_uploaded_at && (
                                <span className="text-muted-foreground">
                                  {" · subido el "}
                                  {format(
                                    new Date(appointment.transfer_receipt_uploaded_at),
                                    "d MMM, HH:mm",
                                    { locale: es }
                                  )}
                                </span>
                              )}
                            </p>
                          )}
                          {receipt === "rejected" && appointment.transfer_receipt_note && (
                            <p className="text-sm">
                              <span className="font-semibold">Motivo del rechazo: </span>
                              {appointment.transfer_receipt_note}
                            </p>
                          )}
                          {appointment.notes && (
                            <p className="bg-muted px-3 py-2 text-sm text-foreground">
                              <span className="font-semibold">Nota: </span>
                              {appointment.notes}
                            </p>
                          )}
                        </div>

                        {/* Acciones */}
                        <div className="flex flex-wrap gap-2 md:max-w-[22rem] md:justify-end">
                          {receiptToReview && (
                            <>
                              <Button
                                variant="ink"
                                disabled={busy}
                                className={cn(actionSize, "flex-1 md:flex-none")}
                                onClick={() => openAccept(appointment)}
                              >
                                <Check className="mr-1 h-4 w-4" /> Aceptar comprobante
                              </Button>
                              <Button
                                variant="outline"
                                disabled={busy}
                                className={cn(actionSize, "flex-1 md:flex-none")}
                                onClick={() => openReject(appointment)}
                              >
                                Rechazar comprobante
                              </Button>
                            </>
                          )}
                          {isActive && (
                            <>
                              {isPending && !receiptToReview && (
                                <Button
                                  variant="ink"
                                  disabled={busy}
                                  className={cn(actionSize, "flex-1 md:flex-none")}
                                  onClick={() =>
                                    changeStatus(appointment, "confirm", "confirmed")
                                  }
                                >
                                  <Check className="mr-1 h-4 w-4" /> Confirmar
                                </Button>
                              )}
                              {canComplete(appointment, now) && (
                                <Button
                                  variant="outline"
                                  disabled={busy}
                                  className={cn(actionSize, "flex-1 md:flex-none")}
                                  onClick={() =>
                                    changeStatus(appointment, "complete", "completed")
                                  }
                                >
                                  <CheckCheck className="mr-1 h-4 w-4" /> Completar
                                </Button>
                              )}
                              <Button
                                variant="ghost"
                                disabled={busy}
                                className={cn(
                                  actionSize,
                                  "text-destructive hover:text-destructive"
                                )}
                                onClick={() => openCancel(appointment)}
                              >
                                <X className="mr-1 h-4 w-4" /> Cancelar
                              </Button>
                            </>
                          )}
                          {appointment.status === "completed" &&
                            balanceDue(appointment) > 0 && (
                            <Button
                              variant="outline"
                              disabled={busy}
                              className={cn(actionSize, "flex-1 md:flex-none")}
                              onClick={() => openPayment(appointment)}
                            >
                              <DollarSign className="mr-1 h-4 w-4" /> Registrar pago
                            </Button>
                          )}
                          {appointment.status === "cancelled" &&
                            appointment.deposit_status === "paid" && (
                              <Button
                                variant="outline"
                                disabled={busy}
                                className={cn(actionSize, "flex-1 md:flex-none")}
                                onClick={() => setRefundTarget(appointment)}
                              >
                                <Banknote className="mr-1 h-4 w-4" /> Marcar depósito
                                como reembolsado
                              </Button>
                            )}
                          {canReactivate(appointment, now) && (
                            <Button
                              variant="ghost"
                              disabled={busy}
                              onClick={() =>
                                changeStatus(appointment, "reactivate", "pending")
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

      {/* Cancelar cita */}
      <Dialog
        open={cancelTarget !== null}
        onOpenChange={(open) => !open && setCancelTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-3xl">Cancelar cita</DialogTitle>
            <DialogDescription className="first-letter:uppercase">
              {describe(cancelTarget)}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="cancel-reason">Motivo (opcional)</Label>
            <Textarea
              id="cancel-reason"
              value={cancelReason}
              maxLength={500}
              rows={3}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Ej.: se nos presentó una emergencia"
              aria-describedby="cancel-reason-hint"
            />
            <p id="cancel-reason-hint" className="text-sm text-muted-foreground">
              Le enviaremos un correo al cliente con el aviso
              {cancelReason.trim() ? " y este motivo" : ""}.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelTarget(null)}>
              Volver
            </Button>
            <Button
              variant="destructive"
              onClick={submitCancel}
              disabled={busyId !== null}
            >
              {busyId ? "Cancelando..." : "Cancelar cita"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reembolso de depósito */}
      <Dialog
        open={refundTarget !== null}
        onOpenChange={(open) => !open && setRefundTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-3xl">
              Depósito reembolsado
            </DialogTitle>
            <DialogDescription>
              ¿Ya reembolsaste el depósito
              {refundTarget?.deposit_amount
                ? ` de ${formatMoney(refundTarget.deposit_amount, refundTarget.services?.currency ?? "DOP")}`
                : ""}{" "}
              por PayPal? Esto solo actualiza el registro: el pago deja de
              contar en tus ingresos. No procesa el reembolso.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRefundTarget(null)}>
              Volver
            </Button>
            <Button onClick={submitRefund} disabled={busyId !== null}>
              {busyId ? "Guardando..." : "Sí, ya lo reembolsé"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Aceptar comprobante de transferencia */}
      <Dialog
        open={acceptTarget !== null}
        onOpenChange={(open) => !open && setAcceptTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-3xl">Aceptar comprobante</DialogTitle>
            <DialogDescription className="first-letter:uppercase">
              {describe(acceptTarget)}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              submitAccept();
            }}
          >
            <p className="text-sm">
              Revisa que la transferencia llegó a tu cuenta antes de aceptar.{" "}
              {acceptTarget && (
                <a
                  href={receiptHref(acceptTarget.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold underline underline-offset-4"
                >
                  Ver comprobante
                </a>
              )}
            </p>
            {acceptDue > 0 && (
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={acceptRegister}
                    onChange={(e) => setAcceptRegister(e.target.checked)}
                    className="size-4 accent-foreground"
                  />
                  Registrar el pago por transferencia
                </label>
                {acceptRegister && (
                  <>
                    <Label htmlFor="accept-amount">
                      Monto recibido ({acceptTarget?.services?.currency ?? "DOP"})
                    </Label>
                    <Input
                      id="accept-amount"
                      type="number"
                      inputMode="decimal"
                      min={0.01}
                      step={0.01}
                      max={acceptDue}
                      className="tabular"
                      value={acceptAmount}
                      aria-invalid={acceptError ? true : undefined}
                      aria-describedby={acceptError ? "accept-amount-error" : undefined}
                      onChange={(e) => setAcceptAmount(e.target.value)}
                    />
                    {acceptError && (
                      <p id="accept-amount-error" className="text-sm text-destructive">
                        {acceptError}
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
            <p className="text-sm text-muted-foreground">
              La cita queda confirmada y le avisamos al cliente por correo.
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAcceptTarget(null)}>
                Volver
              </Button>
              <Button type="submit" disabled={busyId !== null || acceptError !== null}>
                {busyId ? "Guardando..." : "Aceptar y confirmar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Rechazar comprobante de transferencia */}
      <Dialog
        open={rejectTarget !== null}
        onOpenChange={(open) => !open && setRejectTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-3xl">Rechazar comprobante</DialogTitle>
            <DialogDescription className="first-letter:uppercase">
              {describe(rejectTarget)}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="reject-reason">Motivo (opcional)</Label>
            <Textarea
              id="reject-reason"
              value={rejectReason}
              maxLength={500}
              rows={3}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Ej.: el monto no coincide, o no se ve la referencia"
              aria-describedby="reject-reason-hint"
            />
            <p id="reject-reason-hint" className="text-sm text-muted-foreground">
              La cita sigue pendiente. Le enviaremos un correo al cliente para que
              suba otro comprobante{rejectReason.trim() ? ", con este motivo" : ""}.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectTarget(null)}>
              Volver
            </Button>
            <Button variant="destructive" onClick={submitReject} disabled={busyId !== null}>
              {busyId ? "Guardando..." : "Rechazar comprobante"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Registrar pago */}
      <Dialog
        open={payTarget !== null}
        onOpenChange={(open) => !open && setPayTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-3xl">Registrar pago</DialogTitle>
            <DialogDescription className="first-letter:uppercase">
              {describe(payTarget)}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              submitPayment();
            }}
          >
            <p className="text-sm">
              Saldo pendiente:{" "}
              <span className="font-semibold tabular">
                {formatMoney(payDue, payTarget?.services?.currency ?? "DOP")}
              </span>
            </p>
            <div className="space-y-2">
              <Label htmlFor="pay-amount">
                Monto ({payTarget?.services?.currency ?? "DOP"})
              </Label>
              <Input
                id="pay-amount"
                type="number"
                inputMode="decimal"
                min={0.01}
                step={0.01}
                max={payDue}
                className="tabular"
                value={payAmount}
                aria-invalid={payError ? true : undefined}
                aria-describedby={payError ? "pay-amount-error" : undefined}
                onChange={(e) => setPayAmount(e.target.value)}
              />
              {payError && (
                <p id="pay-amount-error" className="text-sm text-destructive">
                  {payError}
                </p>
              )}
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Método</legend>
              <div role="radiogroup" aria-label="Método de pago" className="flex gap-2">
                {methodOptions.map((m) => {
                  const selected = payMethod === m.value;
                  return (
                    <button
                      key={m.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setPayMethod(m.value)}
                      className={cn(
                        "h-11 flex-1 border px-4 text-sm font-semibold transition-colors",
                        selected
                          ? "border-foreground bg-foreground text-background"
                          : "border-input bg-card text-foreground hover:border-foreground"
                      )}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPayTarget(null)}>
                Volver
              </Button>
              <Button type="submit" disabled={busyId !== null || payError !== null}>
                {busyId ? "Guardando..." : "Registrar pago"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
