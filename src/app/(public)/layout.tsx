import Link from "next/link";

export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <div className="flex-1">{children}</div>
      <footer className="pb-8 pt-16">
        <p className="mx-auto max-w-6xl px-4 text-sm text-muted-foreground sm:px-8">
          Reservas en línea con{" "}
          <Link
            href="/"
            className="font-display text-base text-foreground underline-offset-4 hover:underline"
          >
            Agendalo
          </Link>
          {" · "}
          <Link href="/terminos" className="underline-offset-4 hover:underline">Términos</Link>
          {" · "}
          <Link href="/privacidad" className="underline-offset-4 hover:underline">Privacidad</Link>
        </p>
      </footer>
    </div>
  );
}
