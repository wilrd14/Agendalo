import Link from "next/link";

export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <div className="flex-1">{children}</div>
      <footer className="px-4 pb-8 pt-16 sm:px-8">
        <p className="mx-auto max-w-6xl text-sm text-muted-foreground">
          Reservas en línea con{" "}
          <Link
            href="/"
            className="font-display text-base text-foreground underline-offset-4 hover:underline"
          >
            Agendalo
          </Link>
        </p>
      </footer>
    </div>
  );
}
