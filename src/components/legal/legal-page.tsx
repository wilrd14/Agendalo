import Link from "next/link";
import { LEGAL } from "@/lib/legal";

export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12 sm:px-8 sm:py-16">
      <Link href="/" className="font-display text-lg underline-offset-4 hover:underline">
        Agendalo
      </Link>
      <h1 className="font-display mt-8 text-4xl sm:text-5xl">{title}</h1>
      <p className="mt-3 text-sm text-muted-foreground">Última actualización: {LEGAL.actualizado}</p>
      <div className="mt-10 space-y-10 text-base leading-relaxed [&_h2]:font-display [&_h2]:mb-3 [&_h2]:text-2xl [&_li]:ml-5 [&_li]:list-disc [&_li]:mt-1.5 [&_p+p]:mt-3 [&_a]:underline [&_a]:underline-offset-4">
        {children}
      </div>
      <nav aria-label="Documentos legales" className="mt-14 border-t pt-6 text-sm">
        <Link href="/terminos" className="underline-offset-4 hover:underline">Términos de uso</Link>
        {" · "}
        <Link href="/privacidad" className="underline-offset-4 hover:underline">Política de privacidad</Link>
      </nav>
    </main>
  );
}
