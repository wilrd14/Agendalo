"use client";

import { useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { CancellationState } from "@/lib/cancellation";
import type { TransferReceiptStatus } from "@/lib/transfer-receipt";
import TransferReceiptUpload from "@/components/booking/transfer-receipt-upload";

export interface CancelPoster {
  serviceName: string;
  businessName: string;
  businessSlug: string | null;
  businessPhone: string | null;
  /** "YYYY-MM-DD" */
  date: string;
  /** "HH:MM" */
  startTime: string;
  endTime: string;
}

/** Comprobante de transferencia de la cita (null: no aplica). */
export interface CancelReceipt {
  status: TransferReceiptStatus | null;
  note: string | null;
}

const HEADINGS: Record<CancellationState, string> = {
  allowed: "¿Cancelar tu cita?",
  cancelled: "Cita cancelada",
  past: "Esta cita ya pasó",
  too_late: "Faltan menos de 24 horas",
};

function longDate(date: string): string {
  const d = new Date(`${date}T00:00:00`);
  return Number.isNaN(d.getTime()) ? date : format(d, "EEEE d 'de' MMMM", { locale: es });
}

/** Teléfono para un enlace tel: (solo dígitos y +). */
function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

export default function CancelAppointment({
  token,
  poster,
  initialState,
  receipt = null,
}: {
  token: string;
  poster: CancelPoster;
  initialState: CancellationState;
  receipt?: CancelReceipt | null;
}) {
  const [state, setState] = useState<CancellationState>(initialState);
  const [justCancelled, setJustCancelled] = useState(false);
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/appointments/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, reason: reason.trim() || undefined }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        setState("cancelled");
        setJustCancelled(true);
        return;
      }
      if (data?.state && data.state in HEADINGS) {
        setState(data.state as CancellationState);
        return;
      }
      setError(data?.error ?? "No se pudo cancelar la cita, intenta de nuevo.");
    } catch {
      setError("No se pudo cancelar la cita. Revisa tu conexión e intenta de nuevo.");
    } finally {
      setLoading(false);
    }
  };

  const bookHref = poster.businessSlug ? `/${poster.businessSlug}/book` : "/";
  const muted = state === "cancelled" || state === "past";

  let description: React.ReactNode;
  if (state === "allowed") {
    description = `Si cancelas, el horario queda libre para otra persona y ${poster.businessName} verá tu cita como cancelada. Te enviaremos la confirmación por email.`;
  } else if (state === "cancelled") {
    description = justCancelled
      ? "Listo, tu cita quedó cancelada. Te enviamos la confirmación por email."
      : "Esta cita ya estaba cancelada. No tienes que hacer nada más.";
  } else if (state === "past") {
    description = "La hora de esta cita ya pasó, así que no se puede cancelar.";
  } else {
    description = poster.businessPhone ? (
      <>
        Desde el enlace solo se puede cancelar con 24 horas de antelación. Para
        cancelar o cambiar tu cita, escribe a {poster.businessName} al{" "}
        <a
          href={telHref(poster.businessPhone)}
          className="font-semibold underline underline-offset-4 tabular"
        >
          {poster.businessPhone}
        </a>
        .
      </>
    ) : (
      `Desde el enlace solo se puede cancelar con 24 horas de antelación. Para cancelar o cambiar tu cita, escribe a ${poster.businessName}.`
    );
  }

  return (
    <main className="mx-auto max-w-4xl px-4 pt-10 sm:px-8 sm:pt-20">
      <h1
        className="font-display text-balance text-5xl sm:text-7xl"
        aria-live="polite"
      >
        {HEADINGS[state]}
      </h1>
      <p
        role={state === "too_late" ? "status" : undefined}
        className="mt-5 max-w-[52ch] text-lg leading-relaxed sm:text-xl"
      >
        {description}
      </p>

      <dl
        className={`reprint mt-8 flex flex-col gap-6 px-5 py-7 sm:mt-10 sm:gap-8 sm:px-10 sm:py-10 ${
          muted ? "bg-tone-1 text-muted-foreground" : "bg-card"
        }`}
      >
        <div>
          <dt className="text-sm font-semibold">Servicio</dt>
          <dd
            className={`font-display mt-1 text-balance break-words text-4xl sm:text-6xl ${
              state === "cancelled" ? "line-through decoration-4" : ""
            }`}
          >
            {poster.serviceName}
          </dd>
        </div>
        <div>
          <dt className="text-sm font-semibold">Día</dt>
          <dd className="font-display mt-1 text-3xl sm:text-5xl">{longDate(poster.date)}</dd>
        </div>
        <div>
          <dt className="text-sm font-semibold">Hora</dt>
          <dd className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span
              className={`font-display tabular text-6xl sm:text-8xl ${muted ? "" : "marker"}`}
            >
              {poster.startTime}
            </span>
            {poster.endTime && (
              <span className="text-lg font-semibold tabular">hasta las {poster.endTime}</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-sm font-semibold">Negocio</dt>
          <dd className="font-display mt-1 text-balance break-words text-3xl sm:text-5xl">
            {poster.businessName}
          </dd>
        </div>
      </dl>

      {receipt && state !== "cancelled" && state !== "past" && (
        <div className="mt-8 max-w-xl">
          <TransferReceiptUpload
            token={token}
            businessName={poster.businessName}
            initialStatus={receipt.status}
            initialNote={receipt.note}
          />
        </div>
      )}

      {state === "allowed" && (
        <form onSubmit={handleCancel} className="mt-8 flex max-w-xl flex-col gap-4">
          <div>
            <Label htmlFor="reason" className="text-base">
              Motivo (opcional)
            </Label>
            <Textarea
              id="reason"
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Cuéntale al negocio por qué cancelas"
              className="mt-2"
            />
          </div>
          {error && (
            <p role="alert" className="border-l-4 border-destructive bg-destructive/10 px-4 py-3 text-sm">
              {error}
            </p>
          )}
          <Button
            type="submit"
            variant="outline"
            size="lg"
            disabled={loading}
            className="h-14 w-full border-destructive text-base text-destructive hover:bg-destructive hover:text-background sm:w-auto"
          >
            {loading ? "Cancelando..." : "Sí, cancelar mi cita"}
          </Button>
        </form>
      )}

      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        {state === "too_late" && poster.businessPhone && (
          <a
            href={telHref(poster.businessPhone)}
            className={buttonVariants({ size: "lg", className: "h-14 w-full px-8 text-base sm:w-auto" })}
          >
            Llamar al negocio
          </a>
        )}
        {muted && (
          <Link
            href={bookHref}
            className={buttonVariants({ size: "lg", className: "h-14 w-full px-8 text-base sm:w-auto" })}
          >
            Reservar otra cita
          </Link>
        )}
        <Link
          href="/history"
          className={buttonVariants({
            variant: "outline",
            size: "lg",
            className: "h-14 w-full px-8 text-base sm:w-auto",
          })}
        >
          Ver mis citas
        </Link>
      </div>
    </main>
  );
}
