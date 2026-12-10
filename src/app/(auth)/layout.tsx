import Link from "next/link";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-background lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      {/* El afiche: campo rosa a sangre. En móvil se reduce a una franja. */}
      <aside className="bg-primary text-ink lg:sticky lg:top-0 lg:h-dvh">
        <div className="flex h-full flex-col justify-between gap-4 px-4 py-5 sm:px-8 lg:px-12 lg:py-12">
          <Link
            href="/"
            aria-label="Agendalo, ir al inicio"
            className="font-display block text-[clamp(3rem,15vw,5rem)] lg:text-[min(calc(29vw-3rem),40vh)]"
          >
            {/* En el afiche grande la palabra se parte en dos líneas, como un cartel de baile */}
            <span className="lg:block">Agen</span>
            <span className="lg:block">dalo</span>
          </Link>
          <p className="max-w-[34ch] text-base font-medium leading-snug lg:text-2xl lg:leading-tight">
            Tus clientes reservan y pagan solos desde tu enlace. Citas, horarios,
            empleados y cobros en un solo lugar.
          </p>
        </div>
      </aside>

      <main className="flex items-start justify-center px-4 py-10 sm:px-8 lg:items-center lg:py-16">
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}
