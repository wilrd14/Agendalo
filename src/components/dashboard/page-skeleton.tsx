import { cn } from "@/lib/utils";

/** Barra plana de tono en el lugar exacto del dato que falta. Sin brillo animado. */
export function Bar({ className }: { className?: string }) {
  return <span aria-hidden className={cn("block bg-tone-2", className)} />;
}

/**
 * Estado de carga de las pantallas del panel: el título real aparece de una
 * vez y el contenido se dibuja con barras a su tamaño final, para que nada
 * salte cuando llegan los datos.
 */
export function PageSkeleton({
  title,
  children,
  wide = false,
}: {
  /** Sin título conocido (p. ej. el nombre del negocio), se dibuja una barra. */
  title?: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className={cn(!wide && "mx-auto max-w-6xl")}
      aria-busy="true"
      aria-live="polite"
    >
      <div className="mb-6">
        {title ? (
          <h1 className="font-display text-5xl md:text-6xl text-foreground">
            {title}
          </h1>
        ) : (
          <Bar className="h-12 w-72 max-w-full md:h-14" />
        )}
        <Bar className="mt-3 h-4 w-64 max-w-full" />
      </div>
      <p className="sr-only">Cargando…</p>
      {children}
    </div>
  );
}

/** Filas de lista con la misma altura que las reales. */
export function RowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <ul className="divide-y divide-border">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="grid grid-cols-[5rem_1fr] gap-4 py-4">
          <Bar className="h-5 w-14" />
          <span className="space-y-2">
            <Bar className="h-5 w-1/2" />
            <Bar className="h-4 w-1/3" />
          </span>
        </li>
      ))}
    </ul>
  );
}
