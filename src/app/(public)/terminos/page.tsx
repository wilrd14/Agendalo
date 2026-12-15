import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Términos de uso",
  alternates: { canonical: "/terminos" },
  description: "Condiciones para usar Agendalo, la plataforma de reservas y cobros en línea.",
};

export default function TerminosPage() {
  return (
    <LegalPage title="Términos de uso">
      <section>
        <h2>1. Quiénes somos y qué es Agendalo</h2>
        <p>
          Agendalo es una plataforma web, operada por {LEGAL.responsable} ({LEGAL.ciudad}), con la que un negocio
          (el «Negocio») gestiona citas, horarios, empleados y cobros, y publica un enlace donde sus clientes
          reservan en línea. Al crear una cuenta o reservar a través de Agendalo aceptas estos términos.
        </p>
        <p>
          Agendalo es una herramienta tecnológica. No presta los servicios que se reservan: la relación sobre la
          cita, el servicio y su precio es entre el cliente y el Negocio.
        </p>
      </section>

      <section>
        <h2>2. Cuentas de Negocio</h2>
        <ul>
          <li>Debes ser mayor de edad y dar información veraz sobre ti y tu negocio.</li>
          <li>Eres responsable de tu contraseña y de lo que se haga con tu cuenta.</li>
          <li>Eres responsable de los servicios, precios, horarios y políticas que publicas, y de cumplir las leyes
            que apliquen a tu actividad (incluidas las fiscales y de protección al consumidor).</li>
          <li>No puedes usar Agendalo para actividades ilegales, engañosas o que perjudiquen a terceros.</li>
        </ul>
      </section>

      <section>
        <h2>3. Planes, prueba gratuita y facturación</h2>
        <p>
          Agendalo ofrece los planes Basic (US$90 al mes, unos RD$5,600) y Pro (US$180 al mes, unos RD$11,200).
          El cobro se hace en dólares; el monto en pesos es aproximado. Donde la ley lo exige, el impuesto
          correspondiente se suma al precio al pagar. Quien ya estaba suscrito por PayPal conserva su precio
          anterior (US$85 o US$170) mientras mantenga esa suscripción. Los precios vigentes se muestran en la página principal y en
          Facturación, y pueden cambiar con aviso previo; el cambio no afecta al periodo ya pagado.
        </p>
        <p>
          Al registrarte puedes tener una prueba gratuita de 14 días. Para activarla se te pide aprobar la
          suscripción en PayPal; no se cobra durante la prueba y, si no la cancelas antes de que termine, el primer
          cobro se hace al finalizar. Puedes cancelar la renovación en cualquier momento desde Facturación y
          conservas el acceso hasta el final del periodo pagado o de la prueba.
        </p>
        <p>
          Los cobros recurrentes los procesa PayPal. Los importes en dólares se calculan con una tasa de cambio de
          referencia y pueden variar ligeramente frente al monto en pesos.
        </p>
        <p>
          Salvo que la ley indique otra cosa, los periodos ya cobrados no son reembolsables. Si crees que hubo un
          cobro erróneo, escríbenos a <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a> y lo revisamos.
        </p>
      </section>

      <section>
        <h2>4. Pagos de tus clientes</h2>
        <p>
          Cuando un cliente paga una cita o un depósito con PayPal, el dinero va directamente a la cuenta PayPal
          del Negocio. Agendalo no recibe, guarda ni retiene esos fondos, y no es parte de esa transacción. Los
          reembolsos, depósitos y disputas se resuelven entre el cliente y el Negocio (y PayPal, según sus reglas).
        </p>
        <p>
          Más adelante Agendalo podrá cobrar una comisión sobre los pagos en línea. Si se aplica, se anunciará con
          anticipación en la plataforma antes de que empiece a cobrarse.
        </p>
      </section>

      <section>
        <h2>5. Reservas y cancelaciones</h2>
        <p>
          Al reservar, el cliente da datos de contacto verdaderos para que el Negocio pueda atenderlo. Cada reserva
          trae un enlace para cancelarla; las condiciones (plazos, depósitos y reembolsos) las define el Negocio. El
          cliente recibe correos de confirmación y recordatorio relacionados con su cita.
        </p>
      </section>

      <section>
        <h2>6. Uso aceptable</h2>
        <p>
          No puedes intentar acceder a datos de otros negocios o clientes, sobrecargar el servicio, automatizar
          reservas masivas ni saltarte los límites del plan. Podemos suspender cuentas que incumplan estos términos
          o pongan en riesgo a otros usuarios.
        </p>
      </section>

      <section>
        <h2>7. Tus datos y cierre de cuenta</h2>
        <p>
          Los datos de tu negocio y de tus clientes son tuyos; los tratamos como se explica en la{" "}
          <Link href="/privacidad">Política de privacidad</Link>. Puedes cerrar tu cuenta en cualquier momento desde el
          panel. Al hacerlo se cancela la suscripción en PayPal y se eliminan tus datos, salvo lo que debamos
          conservar por obligación legal.
        </p>
      </section>

      <section>
        <h2>8. Disponibilidad y responsabilidad</h2>
        <p>
          Hacemos lo posible por mantener el servicio disponible, pero se ofrece «tal cual», sin garantía de que
          funcione sin interrupciones o errores, y puede depender de terceros (hosting, PayPal, correo). En la
          medida que la ley lo permita, Agendalo no responde por pérdidas indirectas, citas perdidas, lucro cesante
          ni por actos del Negocio o de sus clientes; y nuestra responsabilidad total frente a ti se limita a lo que
          hayas pagado a Agendalo en los 3 meses previos al hecho.
        </p>
      </section>

      <section>
        <h2>9. Cambios, ley aplicable y contacto</h2>
        <p>
          Podemos actualizar estos términos; la fecha de arriba indica la última versión y, si el cambio es
          importante, te avisaremos por correo o en el panel. Estos términos se rigen por las leyes de la República
          Dominicana y cualquier disputa se somete a los tribunales de Santo Domingo, sin perjuicio de los derechos
          que la ley te dé como consumidor.
        </p>
        <p>
          Escríbenos a <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>.
        </p>
      </section>
    </LegalPage>
  );
}
