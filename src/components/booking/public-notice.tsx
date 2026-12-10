import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

type Tone = "done" | "neutral" | "problem";

interface NoticeAction {
  href: string;
  label: string;
  primary?: boolean;
}

/**
 * Pantalla de estado de la reserva pública (pago recibido, pago cancelado,
 * sesión vencida, error). El titular hace de afiche; el tono decide el campo:
 * rosa cuando la cita quedó hecha, papel cuando no.
 */
export default function PublicNotice({
  title,
  description,
  tone = "neutral",
  actions,
  children,
}: {
  title: string;
  description: string;
  tone?: Tone;
  actions: NoticeAction[];
  children?: React.ReactNode;
}) {
  const field =
    tone === "done"
      ? "bg-primary text-primary-foreground"
      : tone === "problem"
        ? "bg-card"
        : "bg-tone-1";

  return (
    <main className="mx-auto max-w-4xl px-4 pt-10 sm:px-8 sm:pt-20">
      <section
        aria-labelledby="estado-titulo"
        className={`reprint px-5 py-8 sm:px-10 sm:py-12 ${field}`}
      >
        <h1
          id="estado-titulo"
          className="font-display text-balance text-5xl sm:text-7xl"
        >
          {title}
        </h1>
        <p
          role={tone === "problem" ? "alert" : undefined}
          className="mt-5 max-w-[52ch] text-lg leading-relaxed sm:text-xl"
        >
          {description}
        </p>
        {children}
      </section>
      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        {actions.map((action) => (
          <Link
            key={action.href + action.label}
            href={action.href}
            className={buttonVariants({
              variant: action.primary ? "default" : "outline",
              size: "lg",
              className: "h-14 w-full px-8 text-base sm:w-auto",
            })}
          >
            {action.label}
          </Link>
        ))}
      </div>
    </main>
  );
}
