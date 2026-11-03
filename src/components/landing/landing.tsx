import Image from "next/image";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { SITE_HOST } from "@/lib/utils";
import { LivePoster } from "./live-poster";
import { Reveal } from "./reveal";
import credits from "../../../public/landing/credits.json";

const PUBLIC_HOST = SITE_HOST.includes("localhost") ? "agendalo.us" : SITE_HOST;

const STREET = [
  { src: "/landing/calle-el-conde-ccsd-03-2019-5088.jpg", alt: "Terrazas y paraguas rojos en la Calle El Conde" },
  { src: "/landing/calle-el-conde-ccsd-03-2019-5085.jpg", alt: "Gente caminando entre negocios de la Calle El Conde" },
  { src: "/landing/calle-el-conde-ccsd-03-2019-3474.jpg", alt: "Una camarera atiende mesas frente a un bar de la Calle El Conde" },
  { src: "/landing/santo-domingo-calle-el-conde.jpg", alt: "La Calle El Conde peatonal un día de sol" },
];

const PLANS = [
  {
    name: "Basic",
    dop: "RD$5,000",
    usd: "US$85",
    for: "Para el negocio que atiende solo.",
    features: [
      "Hasta 50 citas al mes",
      "1 empleado",
      "Tu página pública de reservas",
      "Confirmaciones y recordatorios por email",
      "Pago por transferencia bancaria",
    ],
  },
  {
    name: "Pro",
    dop: "RD$10,000",
    usd: "US$170",
    for: "Para el negocio con equipo y cobro online.",
    features: [
      "Citas ilimitadas",
      "Hasta 5 empleados, cada uno con su horario",
      "Cobro online con PayPal",
      "Depósito para garantizar cada cita",
      "Reportes de pagos en CSV y PDF",
    ],
  },
];

const FAQ = [
  {
    q: "¿Necesito saber de tecnología?",
    a: "No. Escribes tus servicios, precios y horarios en formularios sencillos y Agendalo arma tu página de reservas. Si sabes mandar un enlace por WhatsApp, sabes usar Agendalo.",
  },
  {
    q: "¿Cómo me pagan mis clientes?",
    a: "Por transferencia a tu cuenta (tus datos bancarios aparecen al confirmar la cita) o, en el plan Pro, con PayPal en línea. Tú decides si cobras la cita completa o solo un depósito para garantizarla.",
  },
  {
    q: "¿Mis clientes tienen que instalar algo?",
    a: "No. Abren tu enlace en el navegador del teléfono, eligen servicio, día y hora, y listo. Reciben la confirmación por email.",
  },
  {
    q: "¿Qué pasa cuando terminan los 14 días de prueba?",
    a: "Durante la prueba tienes todo lo del plan Pro. Al terminar eliges Basic o Pro y lo pagas por PayPal.",
  },
  {
    q: "¿Puedo cancelar?",
    a: "Sí, cuando quieras, desde Facturación. No hay contrato de permanencia.",
  },
];

const STEPS = [
  {
    title: "Pon tus servicios y horarios",
    text: "Nombre, duración y precio de cada servicio, los días que abres y, si tienes equipo, el horario de cada persona.",
  },
  {
    title: "Comparte tu enlace",
    text: "Ponlo en tu Instagram, tu estado de WhatsApp o en la puerta. Tus clientes reservan a cualquier hora, sin llamarte.",
  },
  {
    title: "Recibe la cita y el pago",
    text: "La cita entra a tu agenda, el cliente recibe su confirmación y tú ves si pagó o si falta el depósito.",
  },
];

export function Landing() {
  return (
    <div className="bg-paper text-ink">
      <header className="mx-auto max-w-[1440px] px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
        <Link href="/" className="font-display text-3xl">
          Agendalo
        </Link>
        <nav aria-label="Principal" className="flex items-center gap-1 sm:gap-6">
          <a href="#como-funciona" className="hidden md:inline text-[15px] font-medium hover:underline">
            Cómo funciona
          </a>
          <a href="#precios" className="hidden md:inline text-[15px] font-medium hover:underline">
            Precios
          </a>
          <a href="#preguntas" className="hidden md:inline text-[15px] font-medium hover:underline">
            Preguntas
          </a>
          <Link href="/login" className="px-3 py-2 text-[15px] font-medium hover:underline">
            Entrar
          </Link>
          <Link href="/register" className={buttonVariants({ size: "default" })}>
            Empieza gratis
          </Link>
        </nav>
      </header>

      <main>
        {/* El afiche */}
        <section className="mx-auto max-w-[1440px] px-4 sm:px-8 pt-6 pb-24 md:pb-40">
          <div className="grid gap-16 lg:grid-cols-12 lg:gap-8 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-between gap-10 py-2 lg:py-8">
              <h1 className="font-display text-[clamp(3.4rem,8.2vw,8.25rem)]">
                Tus clientes reservan solos
              </h1>
              <div className="max-w-[34rem]">
                <p className="text-xl leading-snug">
                  Agendalo es tu página de reservas y cobros. Compartes un enlace, tus
                  clientes eligen servicio, día y hora, y pagan por transferencia o PayPal.
                </p>
                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <Link href="/register" className={buttonVariants({ size: "lg" })}>
                    Empieza gratis
                  </Link>
                  <p className="text-[15px]">14 días con todo el plan Pro.</p>
                </div>
              </div>
            </div>
            <div className="lg:col-span-5 min-h-[560px]">
              <LivePoster />
            </div>
          </div>
        </section>

        {/* El enlace */}
        <section id="como-funciona" aria-labelledby="como-titulo" className="bg-marker">
          <div className="mx-auto max-w-[1440px] px-4 sm:px-8 py-20 md:py-28">
            <h2 id="como-titulo" className="font-display text-[clamp(2.75rem,6vw,5.5rem)] max-w-[14ch]">
              Un enlace hace el trabajo
            </h2>
            <p className="mt-10 font-display text-[clamp(2rem,7.4vw,7rem)] break-all">
              {PUBLIC_HOST}/losprimos
            </p>
            <Reveal as="ol" className="mt-14 grid gap-10 md:grid-cols-3 md:gap-8">
              {STEPS.map((step) => (
                <li key={step.title}>
                  <h3 className="text-2xl font-bold tracking-tight">{step.title}</h3>
                  <p className="mt-3 text-lg leading-relaxed">{step.text}</p>
                </li>
              ))}
            </Reveal>
          </div>
          <Reveal className="grid grid-cols-2 lg:grid-cols-4 gap-1 bg-marker">
            {STREET.map((p) => (
              <figure key={p.src} className="overflow-hidden aspect-[4/3]">
                <Image
                  src={p.src}
                  sizes="(min-width: 1024px) 25vw, 50vw"
                  alt={p.alt}
                  width={1920}
                  height={1280}
                  className="h-full w-full object-cover transition-transform duration-700 ease-out hover:scale-[1.04]"
                />
              </figure>
            ))}
          </Reveal>
          <p className="mx-auto max-w-[1440px] px-4 sm:px-8 py-4 text-sm">
            Calle El Conde, Santo Domingo: donde tus clientes ya están, con el teléfono en la mano.
          </p>
        </section>

        {/* El día del dueño */}
        <section aria-labelledby="dia-titulo" className="mx-auto max-w-[1440px] px-4 sm:px-8 py-24 md:py-40">
          <div className="grid gap-10 lg:grid-cols-12 lg:gap-8 items-start">
            <div className="lg:col-span-4">
              <h2 id="dia-titulo" className="font-display text-[clamp(2.75rem,5vw,5rem)]">
                Tu día, de un vistazo
              </h2>
              <p className="mt-6 text-lg leading-relaxed max-w-[30rem]">
                Al abrir Agendalo ves primero tu próxima cita y luego el resto del día en orden. Lo que
                necesita tu atención, como una cita sin confirmar o un depósito pendiente, sale
                aparte.
              </p>
            </div>
            <div className="lg:col-span-8" data-ui>
              <OwnerDayFragment />
            </div>
          </div>
        </section>

        {/* El dinero */}
        <section aria-labelledby="dinero-titulo" className="bg-ink text-paper">
          <div className="mx-auto max-w-[1440px] px-4 sm:px-8 py-24 md:py-36 grid gap-12 lg:grid-cols-12 lg:gap-8">
            <div className="lg:col-span-5">
              <h2 id="dinero-titulo" className="font-display text-[clamp(2.75rem,5vw,5rem)]">
                Cobra antes de que lleguen
              </h2>
              <p className="mt-6 text-lg leading-relaxed text-paper/85 max-w-[30rem]">
                Pide un depósito para garantizar la cita y deja de perder horas por clientes que no
                llegan. Cada pago queda registrado con su estado y su referencia.
              </p>
            </div>
            <dl className="lg:col-span-7 grid gap-1 sm:grid-cols-3">
              <div className="bg-[#222] p-6">
                <dt className="text-lg font-bold">Transferencia</dt>
                <dd className="mt-2 text-[15px] leading-relaxed text-paper/80">
                  Tus datos bancarios le aparecen al cliente al confirmar la cita.
                </dd>
              </div>
              <div className="bg-[#222] p-6">
                <dt className="text-lg font-bold">PayPal</dt>
                <dd className="mt-2 text-[15px] leading-relaxed text-paper/80">
                  El cliente paga en línea en dólares, con la tasa de cambio que tú defines.
                </dd>
              </div>
              <div className="bg-[#222] p-6">
                <dt className="text-lg font-bold">Depósito</dt>
                <dd className="mt-2 text-[15px] leading-relaxed text-paper/80">
                  Un porcentaje o un monto fijo por cita. Lo demás se paga en el local.
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {/* Precios */}
        <section id="precios" aria-labelledby="precios-titulo" className="mx-auto max-w-[1440px] px-4 sm:px-8 py-24 md:py-40">
          <h2 id="precios-titulo" className="font-display text-[clamp(2.75rem,6vw,5.5rem)]">
            Precios
          </h2>
          <p className="mt-4 text-lg max-w-[40rem]">
            Una suscripción mensual. Empiezas con 14 días gratis con todo el plan Pro.
          </p>
          <Reveal className="mt-12 grid gap-12 md:gap-6 md:grid-cols-2">
            {PLANS.map((plan, i) => (
              <article
                key={plan.name}
                aria-labelledby={`plan-${plan.name}`}
                className={`p-6 sm:p-10 flex flex-col ${i === 1 ? "bg-pink" : "bg-tone-1"}`}
              >
                <h3 id={`plan-${plan.name}`} className="font-display text-5xl">
                  {plan.name}
                </h3>
                <p className="mt-2 text-lg">{plan.for}</p>
                <p className="mt-8 font-display text-[clamp(3.5rem,6vw,5.5rem)] tabular">
                  {plan.dop}
                  <span className="text-2xl"> /mes</span>
                </p>
                <p className="mt-2 text-[15px]">
                  Se cobra {plan.usd} al mes por PayPal.
                </p>
                <ul className="mt-8 space-y-3 text-lg flex-1">
                  {plan.features.map((f) => (
                    <li key={f} className="flex gap-3">
                      <span aria-hidden className="mt-[0.6em] h-2 w-2 shrink-0 bg-ink" />
                      {f}
                    </li>
                  ))}
                </ul>
                <Link
                  href="/register"
                  className={`mt-10 self-start ${buttonVariants({ size: "lg", variant: i === 1 ? "ink" : "default" })}`}
                >
                  Probar {plan.name} gratis
                </Link>
              </article>
            ))}
          </Reveal>
        </section>

        {/* Preguntas */}
        <section id="preguntas" aria-labelledby="faq-titulo" className="bg-tone-1">
          <div className="mx-auto max-w-[1440px] px-4 sm:px-8 py-24 md:py-36 grid gap-10 lg:grid-cols-12 lg:gap-8">
            <div className="lg:col-span-4">
              <h2 id="faq-titulo" className="font-display text-[clamp(2.75rem,5vw,5rem)]">
                Preguntas
              </h2>
              <Image
                sizes="(min-width: 1024px) 30vw, 0px"
                src="/landing/calle-las-damas-santo-domingo-zona-colonial.jpg"
                alt="Calle Las Damas en la Zona Colonial de Santo Domingo"
                width={1920}
                height={1440}
                className="mt-10 hidden lg:block w-full aspect-[3/4] object-cover"
              />
            </div>
            <Reveal className="lg:col-span-8 space-y-2">
              {FAQ.map((item) => (
                <details key={item.q} className="group bg-paper open:bg-card">
                  <summary className="cursor-pointer list-none flex items-center justify-between gap-6 px-6 py-5 text-xl font-bold [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <span aria-hidden className="font-display text-3xl transition-transform duration-200 group-open:rotate-45">
                      +
                    </span>
                  </summary>
                  <p className="px-6 pb-6 text-lg leading-relaxed max-w-[60ch]">{item.a}</p>
                </details>
              ))}
            </Reveal>
          </div>
        </section>
      </main>

      <footer className="bg-pink">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-8 pt-20 pb-8">
          <p className="text-2xl font-bold max-w-[24ch]">
            Tu próxima cita puede entrar mientras duermes.
          </p>
          <Link href="/register" className={`mt-8 ${buttonVariants({ size: "lg", variant: "ink" })}`}>
            Empieza gratis
          </Link>
          <p aria-hidden className="mt-20 font-display text-[clamp(5rem,23vw,22rem)] leading-[0.8] -mb-[0.06em]">
            Agendalo
          </p>
          <div className="mt-8 flex flex-wrap justify-between gap-4 text-[15px]">
            <p>© 2026 Agendalo · República Dominicana</p>
            <p className="basis-full text-sm">
              Fotos de la Calle El Conde y la Calle Las Damas vía Wikimedia Commons:{" "}
              {credits.map((c, i) => (
                <span key={c.file}>
                  <a href={c.page} className="underline" rel="noopener">{c.creator}</a> ({c.license})
                  {i < credits.length - 1 ? ", " : "."}
                </span>
              ))}
            </p>
            <p>
              <Link href="/login" className="underline">Entrar</Link>
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}

/* Fragmento real de la interfaz del dueño, con datos de ejemplo. */
function OwnerDayFragment() {
  const today = [
    { time: "9:00", client: "Ramón Peña", service: "Corte", who: "Luis", done: true },
    { time: "10:30", client: "Carlos Almonte", service: "Corte + barba", who: "Luis", done: true },
    { time: "1:00", client: "Miguel Tavárez", service: "Recorte de barba", who: "Junior", done: false, next: true },
    { time: "3:30", client: "José Rosario", service: "Corte + barba", who: "Luis", done: false },
    { time: "5:00", client: "Andrés Mejía", service: "Corte", who: "Junior", done: false, pending: true },
  ];
  return (
    <figure className="bg-card">
      <div className="bg-ink text-paper p-6 sm:p-8">
        <p className="text-[15px] text-paper/70">Próxima cita · en 25 min</p>
        <p className="mt-3 font-display text-[clamp(2.75rem,5.5vw,5rem)]">
          <span className="bg-marker text-ink px-[0.12em]">1:00 PM</span> Recorte de barba
        </p>
        <p className="mt-3 text-lg">Miguel Tavárez · con Junior · Depósito pagado</p>
      </div>
      <table className="w-full text-left text-[15px]">
        <caption className="sr-only">Citas de hoy (ejemplo)</caption>
        <thead className="text-muted-foreground">
          <tr>
            <th scope="col" className="px-6 sm:px-8 pt-5 pb-2 font-medium">Hora</th>
            <th scope="col" className="px-2 pt-5 pb-2 font-medium">Cliente</th>
            <th scope="col" className="hidden sm:table-cell px-2 pt-5 pb-2 font-medium">Servicio</th>
            <th scope="col" className="px-6 sm:px-8 pt-5 pb-2 font-medium text-right">Estado</th>
          </tr>
        </thead>
        <tbody>
          {today.map((row) => (
            <tr key={row.time} className={row.done ? "text-muted-foreground" : ""}>
              <td className="px-6 sm:px-8 py-3 tabular font-semibold">{row.time}</td>
              <td className="px-2 py-3">{row.client}</td>
              <td className="hidden sm:table-cell px-2 py-3">{row.service}</td>
              <td className="px-6 sm:px-8 py-3 text-right">
                {row.done ? "Completada" : row.pending ? (
                  <span className="font-semibold">Sin confirmar</span>
                ) : row.next ? (
                  <span className="font-semibold">Próxima</span>
                ) : (
                  "Confirmada"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption className="px-6 sm:px-8 py-4 text-sm text-muted-foreground">
        Pantalla de inicio de Agendalo con datos de ejemplo.
      </figcaption>
    </figure>
  );
}
