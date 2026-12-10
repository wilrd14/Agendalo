import { format } from "date-fns";
import { es } from "date-fns/locale";
import { finalizePaypalPayment } from "@/lib/service-payment";
import { createServiceClient } from "@/lib/supabase/server";
import PublicNotice from "@/components/booking/public-notice";
import { formatMoney, formatUsd } from "@/components/booking/money";

export const dynamic = "force-dynamic";

const SESSION_EXPIRED = "La sesión de pago expiró";

/** Datos de la sesión que se muestran en el afiche (solo lectura). */
interface SessionSummary {
  paypal_order_id: string | null;
  business_id: string;
  service_id: string;
  appointment_date: string;
  start_time: string;
  end_time: string;
  amount_dop: number;
  amount_usd: number;
  currency: string;
  session_type?: string | null;
}

interface PosterData {
  serviceName: string | null;
  businessName: string | null;
  date: string;
  startTime: string;
  endTime: string;
  paidLocal: number;
  paidUsd: number;
  currency: string;
}

export default async function PaypalReturnPage({
  searchParams,
}: {
  searchParams: Promise<{ session?: string; business?: string }>;
}) {
  const params = await searchParams;
  const sessionId = params.session;

  let title = "Procesando el pago...";
  let description =
    "Estamos confirmando tu reserva. Si esta página no se actualiza, vuelve a intentarlo.";
  let success = false;
  let pending = false;
  let paidWithoutBooking = false;
  let isDeposit = false;
  let businessSlug: string | null = null;
  let poster: PosterData | null = null;

  if (sessionId) {
    try {
      const supabase = createServiceClient();
      const { data } = await supabase
        .from("payment_sessions")
        .select("*")
        .eq("id", sessionId)
        .maybeSingle();
      const session = data as SessionSummary | null;

      // El parámetro `business` de la URL de retorno es el id del negocio,
      // no su slug: el enlace de vuelta se arma con el slug real.
      let businessName: string | null = null;
      let serviceName: string | null = null;
      if (session) {
        const [{ data: biz }, { data: svc }] = await Promise.all([
          supabase
            .from("businesses")
            .select("slug, name")
            .eq("id", session.business_id)
            .maybeSingle(),
          supabase
            .from("services")
            .select("name")
            .eq("id", session.service_id)
            .maybeSingle(),
        ]);
        businessSlug = (biz?.slug as string | undefined) ?? null;
        businessName = (biz?.name as string | undefined) ?? null;
        serviceName = (svc?.name as string | undefined) ?? null;
      }

      if (!session?.paypal_order_id) {
        title = "No se pudo completar la reserva";
        description = "No se encontró la orden de pago.";
      } else {
        const result = await finalizePaypalPayment(
          sessionId,
          session.paypal_order_id
        );
        if (result.success) {
          success = true;
          isDeposit = Boolean(result.isDeposit);
          if (isDeposit) {
            title = "¡Depósito pagado!";
            description =
              "Tu cita quedó confirmada con el depósito de garantía. El resto se paga en el negocio.";
          } else {
            title = "¡Pago recibido!";
            description = "Tu cita quedó confirmada y tu pago procesado.";
          }
          poster = {
            serviceName,
            businessName,
            date: session.appointment_date,
            startTime: session.start_time.slice(0, 5),
            endTime: session.end_time.slice(0, 5),
            paidLocal: Number(session.amount_dop),
            paidUsd: Number(session.amount_usd),
            currency: session.currency,
          };
        } else if (result.pending) {
          pending = true;
          title = "Pago en revisión";
          description = "PayPal está revisando tu pago. Tu cita aún no está confirmada. No vuelvas a pagar; puedes consultar el estado desde esta página.";
        } else if (result.paidWithoutBooking) {
          paidWithoutBooking = true;
          title = "Pago recibido, cita sin confirmar";
          description = result.error ?? "Contacta al negocio antes de volver a reservar.";
        } else if (result.error === SESSION_EXPIRED) {
          title = "Tu sesión de pago venció";
          description =
            "Pasó demasiado tiempo antes de completar el pago y no se cobró nada. Vuelve a elegir tu hora para reservar.";
        } else {
          title = "No se pudo completar la reserva";
          description = result.error ?? "Ocurrió un error al procesar el pago.";
        }
      }
    } catch {
      title = "No se pudo completar la reserva";
      description = "Ocurrió un error al procesar el pago.";
    }
  } else {
    title = "Reserva incompleta";
    description = "No se recibió una referencia de pago válida.";
  }

  const businessHref = businessSlug ? `/${businessSlug}` : "/";

  return (
    <PublicNotice
      tone={success ? "done" : pending ? "neutral" : "problem"}
      title={title}
      description={description}
      actions={
        success
          ? [
              { href: "/history", label: "Ver mis citas", primary: true },
              ...(businessSlug
                ? [{ href: businessHref, label: "Volver al negocio" }]
                : []),
            ]
          : pending || paidWithoutBooking
          ? [
              ...(pending ? [{ href: `/paypal-return?session=${encodeURIComponent(sessionId ?? "")}`, label: "Consultar estado", primary: true }] : []),
              { href: businessHref, label: businessSlug ? "Volver al negocio" : "Volver al inicio" },
            ]
          : [
              {
                href: businessSlug ? `${businessHref}/book` : "/",
                label: businessSlug ? "Volver a reservar" : "Volver al inicio",
                primary: true,
              },
            ]
      }
    >
      {poster && <AppointmentPoster poster={poster} isDeposit={isDeposit} />}
    </PublicNotice>
  );
}

function AppointmentPoster({
  poster,
  isDeposit,
}: {
  poster: PosterData;
  isDeposit: boolean;
}) {
  const day = new Date(`${poster.date}T00:00:00`);
  const longDate = Number.isNaN(day.getTime())
    ? poster.date
    : format(day, "EEEE d 'de' MMMM", { locale: es });

  return (
    <dl className="mt-8 flex flex-col gap-6 border-t-4 border-current pt-6 sm:mt-10 sm:gap-8 sm:pt-8">
      {poster.serviceName && (
        <div>
          <dt className="text-sm font-semibold">Servicio</dt>
          <dd className="font-display mt-1 text-balance break-words text-4xl sm:text-6xl">
            {poster.serviceName}
          </dd>
        </div>
      )}
      <div>
        <dt className="text-sm font-semibold">Día</dt>
        <dd className="font-display mt-1 text-3xl sm:text-5xl">{longDate}</dd>
      </div>
      <div>
        <dt className="text-sm font-semibold">Hora</dt>
        <dd className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="font-display marker tabular text-6xl sm:text-8xl">
            {poster.startTime}
          </span>
          <span className="text-lg font-semibold tabular">
            hasta las {poster.endTime}
          </span>
        </dd>
      </div>
      {poster.businessName && (
        <div>
          <dt className="text-sm font-semibold">Negocio</dt>
          <dd className="font-display mt-1 text-balance break-words text-3xl sm:text-5xl">
            {poster.businessName}
          </dd>
        </div>
      )}
      <div>
        <dt className="text-sm font-semibold">
          {isDeposit ? "Depósito pagado por PayPal" : "Pagado por PayPal"}
        </dt>
        <dd className="mt-1 text-lg font-semibold tabular">
          {formatUsd(poster.paidUsd)}{" "}
          <span className="font-normal">
            ({formatMoney(poster.paidLocal, poster.currency)})
          </span>
        </dd>
      </div>
    </dl>
  );
}
