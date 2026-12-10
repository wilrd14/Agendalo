import { cn } from "@/lib/utils";

/**
 * Estado de una cita en el mundo «Afiche de fiesta»: se lee por el texto y por
 * la forma, no solo por el color.
 * - Pendiente: marco discontinuo (aún no está firme).
 * - Confirmada: bloque de tinta sólida.
 * - Completada: bloque de tono, sin marco.
 * - Cancelada: texto tachado y apagado.
 */
export type AppointmentStatusValue =
  | "pending"
  | "confirmed"
  | "cancelled"
  | "completed";

export const statusLabel: Record<AppointmentStatusValue, string> = {
  pending: "Pendiente",
  confirmed: "Confirmada",
  cancelled: "Cancelada",
  completed: "Completada",
};

const statusShape: Record<AppointmentStatusValue, string> = {
  pending: "border border-dashed border-foreground text-foreground",
  confirmed: "border border-foreground bg-foreground text-background",
  completed: "border border-transparent bg-tone-2 text-foreground",
  cancelled: "border border-transparent text-muted-foreground line-through",
};

export function isAppointmentStatus(
  value: string
): value is AppointmentStatusValue {
  return value in statusLabel;
}

export function StatusTag({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const known = isAppointmentStatus(status);
  return (
    <span
      className={cn(
        "inline-flex h-6 flex-none items-center whitespace-nowrap px-2 text-xs font-semibold",
        known ? statusShape[status] : "border border-border text-muted-foreground",
        className
      )}
    >
      {known ? statusLabel[status] : status}
    </span>
  );
}

export type DepositStatusValue = "unpaid" | "paid" | "refunded";

export const depositLabel: Record<DepositStatusValue, string> = {
  paid: "Depósito pagado",
  unpaid: "Depósito pendiente",
  refunded: "Depósito reembolsado",
};

/** Depósito: texto plano; solo el pendiente lleva marco porque pide atención. */
export function DepositTag({
  status,
  className,
}: {
  status: DepositStatusValue;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 flex-none items-center whitespace-nowrap px-2 text-xs font-medium",
        status === "unpaid"
          ? "border border-dashed border-foreground/60 text-foreground"
          : status === "paid"
            ? "bg-muted text-foreground"
            : "text-muted-foreground",
        className
      )}
    >
      {depositLabel[status]}
    </span>
  );
}

/** "14:30:00" -> "14:30" */
export function shortTime(time: string | null | undefined): string {
  return (time ?? "").slice(0, 5);
}
