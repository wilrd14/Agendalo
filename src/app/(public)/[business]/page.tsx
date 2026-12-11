import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { createServiceClient } from "@/lib/supabase/server";
import { buttonVariants } from "@/components/ui/button";
import { displayNameSize, formatMoney } from "@/components/booking/money";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ business: string }>;
}): Promise<Metadata> {
  const { business } = await params;
  const { data } = await createServiceClient()
    .from("businesses")
    .select("name, slug, description")
    .eq("slug", business)
    .maybeSingle();
  if (!data) return { title: "Negocio no encontrado", robots: { index: false } };
  const description = data.description?.slice(0, 160) || `Reserva tu cita en línea con ${data.name}.`;
  return {
    title: `Reserva tu cita en ${data.name}`,
    description,
    alternates: { canonical: `/${data.slug}` },
    openGraph: { title: data.name, description, url: `/${data.slug}`, type: "website" },
  };
}

export default async function BusinessPage({
  params,
}: {
  params: Promise<{ business: string }>;
}) {
  const { business } = await params;
  const supabase = createServiceClient();

  const { data: businessData } = await supabase
    .from("businesses")
    .select("id, name, slug, description, logo_url, currency")
    .eq("slug", business)
    .single();

  if (!businessData) {
    notFound();
  }

  const { data: services } = await supabase
    .from("services")
    .select("id, name, description, duration_minutes, price, currency, image_url")
    .eq("business_id", businessData.id)
    .eq("is_active", true);

  const list = services ?? [];
  const bookHref = `/${businessData.slug}/book`;
  const cheapest = list.length
    ? Math.min(...list.map((s) => Number(s.price)))
    : null;

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-8">
      <section className="pb-14 pt-8 sm:pb-20 sm:pt-14">
        {businessData.logo_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={businessData.logo_url}
            alt={`Logo de ${businessData.name}`}
            className="mb-6 size-14 object-cover sm:size-16"
          />
        )}
        <h1
          className="font-display text-balance break-words"
          style={{ fontSize: displayNameSize(businessData.name) }}
        >
          {businessData.name}
        </h1>

        <div className="mt-8 grid gap-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-end md:gap-12">
          {businessData.description ? (
            <p className="max-w-[60ch] text-lg leading-relaxed sm:text-xl">
              {businessData.description}
            </p>
          ) : (
            <span aria-hidden />
          )}
          {list.length > 0 && (
            <div className="flex flex-col gap-2 md:items-end">
              <Link
                href={bookHref}
                className={buttonVariants({
                  size: "lg",
                  className: "h-14 w-full px-10 text-lg md:w-auto",
                })}
              >
                Reservar cita
              </Link>
              {cheapest !== null && list.length > 1 && (
                <p className="text-sm text-muted-foreground tabular">
                  {list.length} servicios · desde{" "}
                  {formatMoney(cheapest, businessData.currency)}
                </p>
              )}
            </div>
          )}
        </div>
      </section>

      <section aria-labelledby="servicios">
        <h2
          id="servicios"
          className="font-display mb-6 text-5xl sm:text-6xl"
        >
          Servicios
        </h2>

        {list.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {list.map((service) => (
              <li key={service.id}>
                <Link
                  href={`${bookHref}?service=${service.id}`}
                  className="group grid min-h-[88px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-1 bg-card px-5 py-5 transition-colors hover:bg-tone-1 sm:gap-x-8 sm:px-8 sm:py-6"
                >
                  <span className="flex min-w-0 items-center gap-4 sm:gap-6">
                    {service.image_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={service.image_url}
                        alt=""
                        className="size-16 shrink-0 object-cover sm:size-20"
                      />
                    )}
                    <span className="min-w-0">
                      <span className="block text-xl font-bold leading-tight sm:text-2xl">
                        {service.name}
                      </span>
                      {service.description && (
                        <span className="mt-1 block max-w-[60ch] text-base text-muted-foreground">
                          {service.description}
                        </span>
                      )}
                      <span className="mt-2 block text-sm font-semibold tabular">
                        {service.duration_minutes} min
                      </span>
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-2 text-right">
                    <span className="font-display text-3xl tabular sm:text-5xl">
                      {formatMoney(Number(service.price), businessData.currency)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-sm font-semibold underline-offset-4 group-hover:underline">
                      Reservar
                      <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="bg-card px-5 py-10 text-lg sm:px-8">
            Este negocio aún no ha publicado servicios. Vuelve pronto para
            reservar.
          </p>
        )}
      </section>
    </main>
  );
}
