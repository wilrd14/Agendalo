import { cn } from "@/lib/utils";

/**
 * Una sección de Configuración: la columna de título y descripción a la izquierda,
 * el panel con los controles a la derecha. En móvil, el título queda encima.
 */
export function SettingsSection({
  id,
  title,
  description,
  aside,
  children,
  className,
}: {
  id: string;
  title: string;
  description?: React.ReactNode;
  /** Algo junto al título: el estado del plan, un aviso corto. */
  aside?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-labelledby={`${id}-title`}
      className={cn(
        "grid gap-4 border-t border-foreground pt-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-10",
        className
      )}
    >
      <div className="space-y-2">
        <h2 id={`${id}-title`} className="text-lg font-bold leading-tight text-foreground">
          {title}
        </h2>
        {description && (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
        {aside}
      </div>
      <div className="min-w-0 space-y-5 bg-card p-4 sm:p-6">{children}</div>
    </section>
  );
}

/** Marca "Plan Pro" junto al título de una sección bloqueada. */
export function ProTag() {
  return (
    <span className="inline-flex items-center border border-foreground px-1.5 py-0.5 text-xs font-semibold text-foreground">
      Plan Pro
    </span>
  );
}
