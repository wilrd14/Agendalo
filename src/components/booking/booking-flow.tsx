"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { format, addDays } from "date-fns";
import { es } from "date-fns/locale";
import { ArrowRight, CalendarPlus, ChevronLeft } from "lucide-react";
import { toast } from "sonner";
import { generateIcsFile, downloadIcsFile } from "@/lib/ics";
import { computeEndTime } from "@/lib/currency";
import { nowInTimezone } from "@/lib/business-time";
import {
  getAvailableSlots,
  getAvailableSlotsAnyEmployee,
  hasAvailabilityOnDay,
  hasAvailabilityOnDayAnyEmployee,
  type BusyInterval,
} from "@/lib/availability";
import { formatMoney, formatUsd, usdEquivalent } from "@/components/booking/money";
import TransferReceiptUpload from "@/components/booking/transfer-receipt-upload";

interface BusinessProps {
  id: string;
  name: string;
  primary_color: string | null;
  currency: string;
  /** Zona horaria del negocio (default America/Santo_Domingo). */
  timezone?: string | null;
}

interface Employee {
  id: string;
  name: string;
  specialty?: string | null;
}

interface Service {
  id: string;
  name: string;
  description: string | null;
  duration_minutes: number;
  price: number;
  currency: string;
}

interface Availability {
  id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  employee_id?: string | null;
}

interface ConfirmedAppointment {
  serviceName: string;
  date: Date;
  startTime: string;
  endTime: string;
}

interface TransferMethod {
  bank_name: string | null;
  account_holder: string | null;
  account_number: string | null;
  transfer_notes: string | null;
}

export default function BookingFlow({
  business,
  services,
  availability,
  employees,
  token,
  transferMethod,
  paypalEnabled,
  paypalConversionRate,
  paypalRateIsAuto = false,
  depositRequired,
  depositType,
  depositPercentage,
  depositFixedAmount,
  defaultClient,
}: {
  business: BusinessProps;
  services: Service[];
  availability: Availability[];
  employees: Employee[];
  token: string;
  transferMethod?: TransferMethod;
  paypalEnabled?: boolean;
  paypalConversionRate?: number;
  /** La tasa viene del Banco Central vía Divisa (el negocio no fijó una). */
  paypalRateIsAuto?: boolean;
  /** True when the business requires a deposit AND it can be collected online (Pro + PayPal configured). */
  depositRequired?: boolean;
  depositType?: "percentage" | "fixed";
  depositPercentage?: number;
  depositFixedAmount?: number;
  /** Datos del cliente con sesión, para prerrellenar «Tus datos». */
  defaultClient?: { name?: string | null; email?: string | null; phone?: string | null } | null;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const serviceIdFromUrl = searchParams.get("service");
  const autoSelectedService = serviceIdFromUrl
    ? services.find((s) => s.id === serviceIdFromUrl) ?? null
    : null;

  const [step, setStep] = useState(autoSelectedService ? 2 : 1);
  const [selectedService, setSelectedService] = useState<Service | null>(autoSelectedService);
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [clientName, setClientName] = useState(defaultClient?.name ?? "");
  const [clientEmail, setClientEmail] = useState(defaultClient?.email ?? "");
  const [clientPhone, setClientPhone] = useState(defaultClient?.phone ?? "");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [confirmedAppointment, setConfirmedAppointment] =
    useState<ConfirmedAppointment | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // Token secreto de la cita recién creada: con él el cliente sube el
  // comprobante de transferencia en la pantalla de confirmación.
  const [appointmentToken, setAppointmentToken] = useState<string | null>(null);
  // Con PayPal y transferencia activos, el cliente elige cómo paga.
  const [payWith, setPayWith] = useState<"paypal" | "transfer">("paypal");
  // Horas ocupadas del día elegido (null mientras se consultan).
  const [busy, setBusy] = useState<BusyInterval[] | null>(null);
  const busyRequest = useRef(0);

  // Al cambiar de paso (o al confirmar) el foco va al titular del paso nuevo
  // y la vista sube: en el teléfono el cambio de paso no se pierde y el
  // lector de pantalla anuncia dónde está el cliente. No se hace al montar.
  const stepView = confirmed ? "confirmada" : `paso-${step}`;
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const heading = document.querySelector<HTMLElement>("[data-step-heading]");
    if (heading) {
      heading.focus({ preventScroll: true });
      heading.scrollIntoView?.({ block: "start", behavior: "smooth" });
    }
  }, [stepView]);

  const businessId = business.id;

  // "Hoy" es el del negocio, no el del navegador ni el del servidor.
  const businessNow = nowInTimezone(business.timezone);
  const employeeId = selectedEmployee?.id ?? null;

  // «Quien esté disponible»: cualquiera de los empleados reservables (la
  // página ya los limita al plan). Sin empleados, el horario del negocio.
  const employeeIds = employees.map((e) => e.id);

  // Próximos 30 días con horario aplicable: el del profesional elegido o, con
  // «Quien esté disponible», el de al menos un empleado.
  const availableDates: Date[] = [];
  const [todayY, todayM, todayD] = businessNow.date.split("-").map(Number);
  const today = new Date(todayY, todayM - 1, todayD);
  for (let i = 0; i < 30; i++) {
    const date = addDays(today, i);
    const works = employeeId
      ? hasAvailabilityOnDay(availability, date.getDay(), employeeId)
      : hasAvailabilityOnDayAnyEmployee(availability, date.getDay(), employeeIds);
    if (works) availableDates.push(date);
  }

  // Horas libres del día elegido: horario aplicable, sin horas ocupadas, sin
  // horas ya pasadas y solo donde el servicio cabe antes del cierre. Con
  // empleado, solo cuentan su horario y sus citas; con «Quien esté
  // disponible», las horas en que al menos un empleado trabaja y está libre
  // (el servidor asigna a uno al reservar).
  const slotParams =
    selectedDate && selectedService && busy
      ? {
          availability,
          date: format(selectedDate, "yyyy-MM-dd"),
          durationMinutes: selectedService.duration_minutes,
          busy,
          now: businessNow,
        }
      : null;
  const availableTimes = !slotParams
    ? []
    : employeeId
      ? getAvailableSlots({ ...slotParams, employeeId })
      : getAvailableSlotsAnyEmployee({ ...slotParams, employeeIds });

  // Consulta las horas ocupadas del día. Si falla, se ofrecen las horas del
  // horario y el servidor sigue validando el solape al reservar.
  const loadBusy = async (date: Date) => {
    const requestId = ++busyRequest.current;
    setBusy(null);
    let intervals: BusyInterval[] = [];
    try {
      const params = new URLSearchParams({
        businessId,
        date: format(date, "yyyy-MM-dd"),
      });
      const res = await fetch(`/api/availability?${params}`, { cache: "no-store" });
      if (res?.ok) {
        const data = await res.json();
        if (Array.isArray(data?.busy)) intervals = data.busy;
      }
    } catch (err) {
      console.error("Error consultando disponibilidad:", err);
    }
    if (requestId === busyRequest.current) setBusy(intervals);
  };

  const handleConfirm = async () => {
    if (!selectedService || !selectedDate || !selectedTime) return;
    setLoading(true);
    setErrorMessage(null);

    const dateStr = format(selectedDate, "yyyy-MM-dd");

    try {
      const res = await fetch("/api/appointments/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          serviceId: selectedService.id,
          employeeId,
          date: dateStr,
          startTime: selectedTime,
          clientName,
          clientEmail,
          clientPhone: clientPhone || undefined,
          notes: notes || undefined,
        }),
      });
      const insertedAppt = await res.json().catch(() => null);

      if (!res.ok) {
        const message: string =
          insertedAppt?.error ?? "No se pudo reservar la cita, intenta de nuevo.";
        if (res.status === 409) {
          // Alguien tomó esa hora: de vuelta a elegir hora, con la
          // disponibilidad al día.
          setSelectedTime(null);
          setStep(2);
          void loadBusy(selectedDate);
        }
        setErrorMessage(message);
        toast.error(message);
        return;
      }

      const endTime: string =
        insertedAppt?.endTime ??
        computeEndTime(selectedTime, selectedService.duration_minutes);

      // El correo de confirmación lo envía el servidor al crear la cita.
      setAppointmentToken(
        typeof insertedAppt?.cancelToken === "string" ? insertedAppt.cancelToken : null
      );
      setConfirmed(true);
      if (selectedDate) {
        const [ch, cm] = endTime.split(":").map(Number);
        const endDate = new Date(selectedDate);
        endDate.setHours(ch, cm, 0, 0);
        setConfirmedAppointment({
          serviceName: selectedService.name,
          date: selectedDate,
          startTime: selectedTime,
          endTime,
        });
      }
      setStep(4);
      toast.success("Cita reservada correctamente");
    } catch (err) {
      // Error de red u otro imprevisto: mensaje en español, sin detalles.
      console.error("Error al reservar:", err);
      const message =
        "No se pudo reservar la cita. Revisa tu conexión e intenta de nuevo.";
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const handlePaypalPayment = async () => {
    if (!selectedService || !selectedDate || !selectedTime) return;
    if (!clientEmail) {
      toast.error("Ingresa tu email");
      return;
    }
    setLoading(true);
    setErrorMessage(null);
    try {
      if (!paypalEnabled || !paypalConversionRate) {
        throw new Error("El pago con PayPal no está disponible para este negocio");
      }

      const endTime = computeEndTime(selectedTime, selectedService.duration_minutes);
      const dateStr = format(selectedDate, "yyyy-MM-dd");

      const res = await fetch("/api/payments/paypal/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: business.id,
          serviceId: selectedService.id,
          employeeId,
          serviceName: selectedService.name,
          price: Number(selectedService.price),
          currency: business.currency,
          conversionRate: paypalConversionRate,
          clientName,
          clientEmail,
          clientPhone: clientPhone || undefined,
          notes: notes || undefined,
          appointmentDate: dateStr,
          startTime: selectedTime,
          endTime,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          // Esa hora ya no está libre: de vuelta a elegir hora, al día.
          setSelectedTime(null);
          setStep(2);
          void loadBusy(selectedDate);
        }
        throw new Error(data.error ?? "Error al iniciar el pago");
      }

      if (!data.approveUrl) {
        throw new Error("No se pudo redirigir a PayPal");
      }

      window.location.assign(data.approveUrl);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al iniciar el pago";
      setErrorMessage(message);
      toast.error(message);
      setLoading(false);
    }
  };

  const depositAmount =
    selectedService && depositRequired
      ? depositType === "fixed"
        ? Number(depositFixedAmount ?? 0)
        : Number(
            ((Number(selectedService.price) * Number(depositPercentage ?? 0)) / 100).toFixed(2)
          )
      : 0;

  // QA-1/QA-2: a deposit is only actually collectible online when it
  // computes to a positive amount (e.g. a free service with a percentage
  // deposit would compute to 0). If it doesn't, fall back to the manual
  // "Confirmar reserva" flow instead of leaving the client with no way to
  // book at all.
  const depositCollectible = depositRequired && depositAmount > 0;

  const handleDepositPayment = async () => {
    if (!selectedService || !selectedDate || !selectedTime) return;
    if (!clientEmail) {
      toast.error("Ingresa tu email");
      return;
    }
    setLoading(true);
    setErrorMessage(null);
    try {
      if (!paypalEnabled || !paypalConversionRate) {
        throw new Error("El pago con PayPal no está disponible para este negocio");
      }

      const endTime = computeEndTime(selectedTime, selectedService.duration_minutes);
      const dateStr = format(selectedDate, "yyyy-MM-dd");

      const res = await fetch("/api/payments/paypal/create-deposit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: business.id,
          serviceId: selectedService.id,
          employeeId,
          serviceName: selectedService.name,
          price: Number(selectedService.price),
          currency: business.currency,
          conversionRate: paypalConversionRate,
          clientName,
          clientEmail,
          clientPhone: clientPhone || undefined,
          notes: notes || undefined,
          appointmentDate: dateStr,
          startTime: selectedTime,
          endTime,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          // Esa hora ya no está libre: de vuelta a elegir hora, al día.
          setSelectedTime(null);
          setStep(2);
          void loadBusy(selectedDate);
        }
        throw new Error(data.error ?? "Error al iniciar el pago del depósito");
      }

      if (!data.approveUrl) {
        throw new Error("No se pudo redirigir a PayPal");
      }

      window.location.assign(data.approveUrl);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al iniciar el pago del depósito";
      setErrorMessage(message);
      toast.error(message);
      setLoading(false);
    }
  };

  const handleAddToCalendar = () => {
    if (!confirmedAppointment || !selectedService) return;

    const pad = (n: number) => String(n).padStart(2, "0");
    const fmt = (d: Date) =>
      d.getFullYear().toString() +
      pad(d.getMonth() + 1) +
      pad(d.getDate()) +
      "T" +
      pad(d.getHours()) +
      pad(d.getMinutes()) +
      "00";

    const start = confirmedAppointment.date;
    start.setHours(
      Number(confirmedAppointment.startTime.split(":")[0]),
      Number(confirmedAppointment.startTime.split(":")[1]),
      0,
      0
    );
    const end = new Date(start);
    end.setMinutes(
      end.getMinutes() + (selectedService.duration_minutes || 60)
    );

    const icsContent = generateIcsFile({
      uid: `${token}-${confirmedAppointment.date.toISOString()}`,
      summary: `${selectedService.name} - ${business.name}`,
      description: `Cita reservada con ${business.name}. Servicio: ${selectedService.name}.`,
      location: business.name,
      dtstart: fmt(start),
      dtend: fmt(end),
      url: `${window.location.origin}/${token}`,
    });

    downloadIcsFile(
      icsContent,
      `cita-${selectedService.name.replace(/\s+/g, "-").toLowerCase()}.ics`
    );

    toast.success("Archivo de calendario descargado. Ábrelo para guardarlo.");
  };

  const money = (amount: number) => formatMoney(amount, business.currency);
  const rate = Number(paypalConversionRate ?? 0);
  const longDate = (d: Date) => format(d, "EEEE d 'de' MMMM", { locale: es });
  const shortDay = (d: Date) => format(d, "EEE", { locale: es }).replace(".", "");
  const shortMonth = (d: Date) => format(d, "MMM", { locale: es }).replace(".", "");

  const hasTransferDetails = Boolean(
    transferMethod &&
      (transferMethod.bank_name ||
        transferMethod.account_number ||
        transferMethod.account_holder)
  );

  // Hay elección cuando el negocio tiene transferencia y además un cobro por PayPal.
  const offerPaymentChoice = hasTransferDetails && (paypalEnabled || depositCollectible);
  const payByTransfer = offerPaymentChoice && payWith === "transfer";

  if (confirmed) {
    const servicePrice = Number(selectedService?.price ?? 0);
    // Si eligió transferir el depósito, se transfiere el depósito; si no, el servicio.
    const transferDeposit = payByTransfer && depositCollectible;
    return (
      <section
        aria-labelledby="cita-reservada"
        className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-12"
      >
        <div>
          <h2
            id="cita-reservada"
            data-step-heading
            tabIndex={-1}
            className="mb-4 scroll-mt-6 text-2xl font-bold outline-none"
          >
            Tu cita está reservada
          </h2>
          <dl className="reprint flex flex-col gap-6 bg-primary px-5 py-7 text-primary-foreground sm:gap-8 sm:px-10 sm:py-10">
            <div>
              <dt className="text-sm font-semibold">Servicio</dt>
              <dd className="font-display mt-1 text-balance break-words text-5xl sm:text-7xl">
                {selectedService?.name}
              </dd>
            </div>
            <div>
              <dt className="text-sm font-semibold">Día</dt>
              <dd className="font-display mt-1 text-4xl sm:text-6xl">
                {selectedDate && longDate(selectedDate)}
              </dd>
            </div>
            <div>
              <dt className="text-sm font-semibold">Hora</dt>
              <dd className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="font-display marker tabular text-7xl sm:text-8xl">
                  {selectedTime}
                </span>
                {confirmedAppointment && (
                  <span className="text-lg font-semibold tabular">
                    hasta las {confirmedAppointment.endTime}
                  </span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-sm font-semibold">Negocio</dt>
              <dd className="font-display mt-1 text-balance break-words text-3xl sm:text-5xl">
                {business.name}
              </dd>
            </div>
          </dl>
        </div>

        <div className="flex flex-col gap-6 lg:pt-12">
          <p className="text-base leading-relaxed">
            Te enviaremos la confirmación a{" "}
            <span className="font-semibold break-all">{clientEmail}</span>.
            Si necesitas cancelar, el enlace viene en ese email.
          </p>

          {hasTransferDetails && transferMethod && (
            <section aria-labelledby="pago-transferencia" className="bg-card p-5 sm:p-6">
              <h3 id="pago-transferencia" className="text-lg font-bold">
                Paga por transferencia
              </h3>
              <dl className="mt-4 flex flex-col gap-3 text-base">
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">
                    {transferDeposit ? "Depósito a transferir" : "Monto"}
                  </dt>
                  <dd className="font-bold tabular">
                    {money(transferDeposit ? depositAmount : servicePrice)}
                  </dd>
                </div>
                {transferMethod.bank_name && (
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-muted-foreground">Banco</dt>
                    <dd className="text-right font-semibold">{transferMethod.bank_name}</dd>
                  </div>
                )}
                {transferMethod.account_holder && (
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-muted-foreground">Titular</dt>
                    <dd className="text-right font-semibold">{transferMethod.account_holder}</dd>
                  </div>
                )}
                {transferMethod.account_number && (
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-muted-foreground">Cuenta</dt>
                    <dd className="select-all text-right font-semibold tabular break-all">
                      {transferMethod.account_number}
                    </dd>
                  </div>
                )}
              </dl>
              {transferMethod.transfer_notes && (
                <p className="mt-4 bg-tone-1 px-4 py-3 text-sm leading-relaxed">
                  {transferMethod.transfer_notes}
                </p>
              )}
            </section>
          )}

          {hasTransferDetails && appointmentToken && (
            <TransferReceiptUpload token={appointmentToken} businessName={business.name} />
          )}

          <div className="flex flex-col gap-2">
            <Button
              variant="ink"
              size="lg"
              className="h-14 w-full text-base"
              onClick={handleAddToCalendar}
            >
              <CalendarPlus className="size-5" aria-hidden /> Agregar a mi calendario
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="h-12 w-full text-base"
              onClick={() => router.push("/history")}
            >
              Ver mis citas
            </Button>
            <Button
              variant="ghost"
              size="lg"
              className="h-12 w-full text-base"
              onClick={() => router.push(`/${token}`)}
            >
              Volver al negocio
            </Button>
          </div>
        </div>
      </section>
    );
  }

  const steps = [
    { n: 1, label: "Servicio" },
    { n: 2, label: "Día y hora" },
    { n: 3, label: "Tus datos" },
  ];

  const payNow = depositCollectible
    ? depositAmount
    : Number(selectedService?.price ?? 0);
  const payNowUsd = usdEquivalent(payNow, rate);

  const ticketKey = [
    selectedService?.id,
    selectedEmployee?.id,
    selectedDate?.toDateString(),
    selectedTime,
  ].join("|");

  const ticketRows: { label: string; value: string | null; big?: boolean }[] = [
    { label: "Servicio", value: selectedService?.name ?? null },
    ...(employees.length > 0
      ? [{ label: "Con", value: selectedEmployee?.name ?? "Quien esté disponible" }]
      : []),
    { label: "Día", value: selectedDate ? longDate(selectedDate) : null },
    { label: "Hora", value: selectedTime, big: true },
  ];

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-14">
      <div className="min-w-0">
        <ol aria-label="Pasos de la reserva" className="mb-8 grid grid-cols-3 gap-1">
          {steps.map((s) => {
            const current = step === s.n;
            const done = step > s.n;
            return (
              <li
                key={s.n}
                aria-current={current ? "step" : undefined}
                className={`border-t-4 pt-2 text-sm font-semibold ${
                  current
                    ? "border-foreground text-foreground"
                    : done
                      ? "border-foreground/40 text-foreground/70"
                      : "border-tone-2 text-muted-foreground"
                }`}
              >
                {s.label}
              </li>
            );
          })}
        </ol>

        {/* Paso 1: servicio */}
        {step === 1 && (
          <section aria-labelledby="paso-servicio">
            <h2
              id="paso-servicio"
              data-step-heading
              tabIndex={-1}
              className="font-display mb-6 scroll-mt-6 text-4xl outline-none sm:text-5xl"
            >
              Elige el servicio
            </h2>
            {services.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {services.map((service) => (
                  <li key={service.id}>
                    <button
                      type="button"
                      data-role="service-card"
                      onClick={() => {
                        setSelectedService(service);
                        setStep(2);
                      }}
                      className="grid min-h-[72px] w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-4 bg-card px-5 py-4 text-left transition-colors hover:bg-tone-1 sm:px-6"
                    >
                      <span className="min-w-0">
                        <span className="block text-lg font-bold leading-tight">
                          {service.name}
                        </span>
                        <span className="mt-1 block text-sm text-muted-foreground tabular">
                          {service.duration_minutes} min
                        </span>
                      </span>
                      <span className="font-display text-3xl tabular">
                        {money(Number(service.price))}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="bg-card px-5 py-10 text-lg">
                Este negocio aún no tiene servicios disponibles.
              </p>
            )}
          </section>
        )}

        {/* Paso 2: profesional, día y hora */}
        {step === 2 && (
          <section aria-labelledby="paso-fecha" className="flex flex-col gap-10">
            <div className="flex items-start gap-2">
              <Button
                variant="ghost"
                size="icon"
                className="-ml-2 size-11 shrink-0"
                aria-label="Volver a servicios"
                onClick={() => setStep(1)}
              >
                <ChevronLeft className="size-6" />
              </Button>
              <div className="min-w-0">
                <h2
                  id="paso-fecha"
                  data-step-heading
                  tabIndex={-1}
                  className="font-display scroll-mt-6 text-balance break-words text-4xl outline-none sm:text-5xl"
                >
                  {selectedService?.name}
                </h2>
                {selectedService && (
                  <p className="mt-2 text-base text-muted-foreground tabular">
                    {selectedService.duration_minutes} min ·{" "}
                    {money(Number(selectedService.price))}
                  </p>
                )}
              </div>
            </div>

            {employees.length > 0 && (
              <fieldset>
                <legend className="mb-3 text-lg font-bold">¿Con quién?</legend>
                <div className="flex flex-wrap gap-2">
                  {[null, ...employees].map((emp) => {
                    const selected = (selectedEmployee?.id ?? null) === (emp?.id ?? null);
                    return (
                      <button
                        key={emp?.id ?? "cualquiera"}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setSelectedEmployee(emp);
                          setSelectedTime(null);
                          setErrorMessage(null);
                        }}
                        className={`min-h-11 px-4 text-base font-semibold transition-colors ${
                          selected
                            ? "bg-foreground text-background"
                            : "bg-card hover:bg-tone-1"
                        }`}
                      >
                        {emp ? emp.name : "Quien esté disponible"}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}

            <fieldset className="min-w-0">
              <legend className="mb-3 text-lg font-bold">Día</legend>
              {availableDates.length > 0 ? (
                <div className="-mx-4 flex snap-x gap-1 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-5 sm:overflow-visible sm:px-0 sm:pb-0 md:grid-cols-7">
                  {availableDates.map((date) => {
                    const selected =
                      selectedDate &&
                      selectedDate.toDateString() === date.toDateString();
                    return (
                      <button
                        key={date.toISOString()}
                        type="button"
                        aria-pressed={Boolean(selected)}
                        aria-label={format(date, "EEEE, d 'de' MMMM", { locale: es })}
                        onClick={() => {
                          setSelectedDate(date);
                          setSelectedTime(null);
                          setErrorMessage(null);
                          void loadBusy(date);
                        }}
                        className={`flex min-h-[84px] w-[68px] shrink-0 snap-start flex-col items-center justify-center gap-0.5 transition-colors sm:w-auto ${
                          selected
                            ? "bg-foreground text-background"
                            : "bg-card hover:bg-tone-1"
                        }`}
                      >
                        <span className="text-sm font-semibold capitalize">{shortDay(date)}</span>
                        <span className="font-display text-4xl tabular">{format(date, "d")}</span>
                        <span className="text-xs font-semibold capitalize">{shortMonth(date)}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="bg-card px-5 py-6 text-base">
                  Este negocio no tiene días disponibles en los próximos 30 días.
                  Escríbele directamente para coordinar tu cita.
                </p>
              )}
            </fieldset>

            <fieldset>
              <legend className="mb-3 text-lg font-bold">Hora</legend>
              {errorMessage && (
                <p
                  role="alert"
                  className="mb-3 border-l-4 border-destructive bg-background px-4 py-3 text-sm font-semibold text-destructive"
                >
                  {errorMessage}
                </p>
              )}
              {selectedDate ? (
                busy === null ? (
                  <p className="bg-tone-1 px-5 py-6 text-base text-muted-foreground" aria-live="polite">
                    Buscando horas libres…
                  </p>
                ) : availableTimes.length > 0 ? (
                  <div className="grid grid-cols-3 gap-1 sm:grid-cols-4 md:grid-cols-6">
                    {availableTimes.map((time) => {
                      const selected = selectedTime === time;
                      return (
                        <button
                          key={time}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => {
                            setSelectedTime(time);
                            setErrorMessage(null);
                          }}
                          className={`min-h-12 text-lg font-bold tabular transition-colors ${
                            selected
                              ? "bg-primary text-primary-foreground"
                              : "bg-card hover:bg-tone-1"
                          }`}
                        >
                          {time}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="bg-card px-5 py-6 text-base">
                    No hay horarios disponibles este día. Prueba con otro día.
                  </p>
                )
              ) : (
                <p className="bg-tone-1 px-5 py-6 text-base text-muted-foreground">
                  Elige un día para ver las horas libres.
                </p>
              )}
            </fieldset>

            <div className="sticky bottom-0 -mx-4 bg-background px-4 py-3 sm:static sm:mx-0 sm:flex sm:justify-end sm:p-0">
              <Button
                size="lg"
                className="h-14 w-full px-10 text-base sm:w-auto"
                disabled={!selectedDate || !selectedTime}
                onClick={() => setStep(3)}
              >
                Continuar <ArrowRight className="size-5" aria-hidden />
              </Button>
            </div>
          </section>
        )}

        {/* Paso 3: datos y pago */}
        {step === 3 && (
          <section aria-labelledby="paso-datos" className="flex flex-col gap-10">
            <div className="flex items-start gap-2">
              <Button
                variant="ghost"
                size="icon"
                className="-ml-2 size-11 shrink-0"
                aria-label="Cambiar día u hora"
                onClick={() => {
                  setErrorMessage(null);
                  setStep(2);
                }}
              >
                <ChevronLeft className="size-6" />
              </Button>
              <h2
                id="paso-datos"
                data-step-heading
                tabIndex={-1}
                className="font-display scroll-mt-6 text-4xl outline-none sm:text-5xl"
              >
                Tus datos de contacto
              </h2>
            </div>

            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 bg-card px-5 py-4 text-base lg:hidden">
              {ticketRows.map((row) => (
                <div key={row.label} className="contents">
                  <dt className="text-muted-foreground">{row.label}</dt>
                  <dd className={`text-right font-semibold first-letter:uppercase ${row.big ? "tabular" : ""}`}>
                    {row.value ?? "—"}
                  </dd>
                </div>
              ))}
            </dl>

            <div className="grid gap-5 sm:grid-cols-2">
              <div className="flex flex-col gap-2 sm:col-span-2">
                <Label htmlFor="clientName" className="text-base">Nombre completo</Label>
                <Input
                  id="clientName"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  autoComplete="name"
                  className="h-12 text-base md:text-base"
                  required
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="clientEmail" className="text-base">Email</Label>
                <Input
                  id="clientEmail"
                  type="email"
                  value={clientEmail}
                  onChange={(e) => setClientEmail(e.target.value)}
                  placeholder="tu@email.com"
                  autoComplete="email"
                  inputMode="email"
                  className="h-12 text-base md:text-base"
                  required
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="clientPhone" className="text-base">Teléfono (opcional)</Label>
                <Input
                  id="clientPhone"
                  type="tel"
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  placeholder="809 000 0000"
                  autoComplete="tel"
                  className="h-12 text-base md:text-base"
                />
              </div>
              <div className="flex flex-col gap-2 sm:col-span-2">
                <Label htmlFor="notes" className="text-base">Notas (opcional)</Label>
                <Input
                  id="notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Algún detalle para el negocio"
                  className="h-12 text-base md:text-base"
                />
              </div>
            </div>

            <section aria-labelledby="resumen-pago" className="bg-card px-5 py-6 sm:px-6">
              <h3 id="resumen-pago" className="text-lg font-bold">
                {depositCollectible ? "Depósito para garantizar la cita" : "Lo que pagas"}
              </h3>
              {offerPaymentChoice && (
                <fieldset className="mt-4">
                  <legend className="text-sm font-semibold">¿Cómo quieres pagar?</legend>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {(
                      [
                        {
                          value: "paypal",
                          title: "PayPal",
                          hint: depositCollectible ? "Pagas el depósito ahora, en dólares." : "Pagas ahora, en dólares.",
                        },
                        {
                          value: "transfer",
                          title: "Transferencia bancaria",
                          hint: "Reservas ahora y te mostramos la cuenta para transferir.",
                        },
                      ] as const
                    ).map((opt) => (
                      <label
                        key={opt.value}
                        className={`flex cursor-pointer gap-3 border-2 p-4 ${
                          payWith === opt.value ? "border-foreground bg-background" : "border-input"
                        }`}
                      >
                        <input
                          type="radio"
                          name="pay-with"
                          value={opt.value}
                          checked={payWith === opt.value}
                          onChange={() => setPayWith(opt.value)}
                          className="mt-1 size-4 accent-[var(--ink)]"
                        />
                        <span>
                          <span className="block font-bold">{opt.title}</span>
                          <span className="block text-sm text-muted-foreground">{opt.hint}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              <dl className="mt-4 flex flex-col gap-3 text-base">
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">Total del servicio</dt>
                  <dd className={`tabular ${depositCollectible ? "font-semibold" : "font-display text-4xl"}`}>
                    {depositCollectible ? (
                      money(Number(selectedService?.price ?? 0))
                    ) : (
                      <span className="marker">{money(Number(selectedService?.price ?? 0))}</span>
                    )}
                  </dd>
                </div>
                {depositCollectible && (
                  <>
                    <div className="flex items-baseline justify-between gap-4">
                      <dt className="font-semibold">
                        {payByTransfer ? "Depósito por transferencia" : "Depósito ahora por PayPal"}
                      </dt>
                      <dd className="font-display text-4xl tabular">
                        <span className="marker">{money(depositAmount)}</span>
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-4">
                      <dt className="text-muted-foreground">Resto en el negocio</dt>
                      <dd className="font-semibold tabular">
                        {money(Math.max(0, Number(selectedService?.price ?? 0) - depositAmount))}
                      </dd>
                    </div>
                  </>
                )}
                {!payByTransfer && (depositCollectible || paypalEnabled) && payNowUsd !== null && (
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-muted-foreground">
                      {depositCollectible ? "Cobro en PayPal" : "Si pagas con PayPal"}
                    </dt>
                    <dd className="font-semibold tabular">{formatUsd(payNowUsd)}</dd>
                  </div>
                )}
              </dl>
              {!payByTransfer && (depositCollectible || paypalEnabled) && rate > 0 && (
                <p className="mt-4 text-sm text-muted-foreground tabular">
                  {paypalRateIsAuto ? (
                    <>
                      PayPal cobra en dólares a la tasa del Banco Central de hoy: {money(rate)} por US$1.
                      Tasa vía{" "}
                      <a href="https://divisa.do" target="_blank" rel="noopener noreferrer" className="underline">
                        Divisa
                      </a>
                      .
                    </>
                  ) : (
                    <>PayPal cobra en dólares al cambio del negocio: {money(rate)} por US$1.</>
                  )}
                </p>
              )}
              {depositCollectible && (
                <p className="mt-2 text-sm text-muted-foreground">
                  Este negocio requiere el depósito para confirmar la cita.
                </p>
              )}

              <div className="mt-6 flex flex-col gap-2">
                {payByTransfer ? (
                  <Button
                    size="lg"
                    className="h-14 w-full text-base"
                    onClick={handleConfirm}
                    disabled={loading || !clientName || !clientEmail}
                  >
                    {loading
                      ? "Procesando..."
                      : depositCollectible
                        ? "Reservar y transferir el depósito"
                        : "Reservar y pagar por transferencia"}
                  </Button>
                ) : depositCollectible ? (
                  <Button
                    size="lg"
                    className="h-14 w-full text-base"
                    onClick={handleDepositPayment}
                    disabled={loading || !clientName || !clientEmail}
                  >
                    {loading
                      ? "Procesando..."
                      : "Pagar depósito con PayPal (USD)"}
                  </Button>
                ) : (
                  <>
                    {/* Con elección de pago, PayPal elegido muestra solo su botón. */}
                    {!offerPaymentChoice && (
                      <Button
                        size="lg"
                        className="h-14 w-full text-base"
                        onClick={handleConfirm}
                        disabled={loading || !clientName || !clientEmail}
                      >
                        {loading ? "Procesando..." : "Confirmar reserva"}
                      </Button>
                    )}
                    {paypalEnabled && (
                      <Button
                        variant={offerPaymentChoice ? "default" : "outline"}
                        size="lg"
                        className={`${offerPaymentChoice ? "h-14" : "h-12"} w-full text-base`}
                        onClick={handlePaypalPayment}
                        disabled={loading || !clientName || !clientEmail}
                      >
                        Pagar ahora con PayPal (USD)
                      </Button>
                    )}
                  </>
                )}
                {errorMessage && (
                  <p
                    role="alert"
                    className="border-l-4 border-destructive bg-background px-4 py-3 text-sm font-semibold text-destructive"
                  >
                    {errorMessage}
                  </p>
                )}
                {(!clientName || !clientEmail) && (
                  <p className="text-sm text-muted-foreground">
                    Escribe tu nombre y tu email para continuar.
                  </p>
                )}
              </div>
            </section>
          </section>
        )}
      </div>

      <aside aria-label="Tu cita" className="hidden lg:block">
        <div className="sticky top-6 bg-card p-6">
          <p className="text-lg font-bold">Tu cita</p>
          <dl key={ticketKey} className="reprint mt-5 flex flex-col gap-5">
            {ticketRows.map((row) => (
              <div key={row.label}>
                <dt className="text-sm font-semibold text-muted-foreground">{row.label}</dt>
                <dd
                  className={`font-display mt-1 break-words ${
                    row.big ? "text-6xl tabular" : "text-3xl"
                  } ${row.value ? "" : "text-tone-2"}`}
                >
                  {row.value ?? "—"}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </aside>
    </div>
  );
}
