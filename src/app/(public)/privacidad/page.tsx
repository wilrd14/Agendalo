import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Política de privacidad",
  alternates: { canonical: "/privacidad" },
  description: "Qué datos personales recoge Agendalo, para qué los usa y cómo ejercer tus derechos.",
};

export default function PrivacidadPage() {
  return (
    <LegalPage title="Política de privacidad">
      <section>
        <h2>1. Quién es responsable</h2>
        <p>
          {LEGAL.responsable}, {LEGAL.ciudad}, opera Agendalo. Contacto para temas de privacidad:{" "}
          <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>. Esta política busca cumplir la Ley 172-13 de
          protección de datos personales de la República Dominicana.
        </p>
        <p>
          Hay dos papeles distintos: para los datos de los clientes que reservan, el <strong>Negocio</strong> decide
          para qué se usan y Agendalo los trata por su cuenta como herramienta; para los datos de las cuentas de
          Negocio y la facturación del servicio, el responsable es Agendalo.
        </p>
      </section>

      <section>
        <h2>2. Qué datos recogemos</h2>
        <ul>
          <li><strong>Dueños de negocio:</strong> correo, contraseña (cifrada, nunca la vemos), nombre y datos del
            negocio, servicios, horarios, empleados, datos para recibir pagos (correo de PayPal, datos bancarios que
            tú decidas mostrar) y estado de tu suscripción.</li>
          <li><strong>Clientes que reservan:</strong> nombre, correo, teléfono, notas de la reserva, servicio, fecha
            y hora, y el estado del pago. Si inician sesión, también su cuenta y el historial de sus citas.</li>
          <li><strong>Pagos:</strong> PayPal procesa los pagos. Nosotros guardamos el identificador de la
            transacción, el monto y el estado; nunca vemos ni guardamos números de tarjeta.</li>
          <li><strong>Técnicos:</strong> dirección IP y ruta consultada para limitar abusos (límite de
            solicitudes) y registros de errores.</li>
        </ul>
      </section>

      <section>
        <h2>3. Para qué los usamos</h2>
        <ul>
          <li>Crear y gestionar cuentas, reservas, pagos y suscripciones.</li>
          <li>Enviar correos de confirmación, cancelación y recordatorio de citas, y avisos de tu suscripción
            (por ejemplo, el fin de la prueba gratuita).</li>
          <li>Proteger el servicio contra fraude y abuso, y cumplir obligaciones legales.</li>
        </ul>
        <p>No vendemos datos personales ni los usamos para publicidad de terceros.</p>
      </section>

      <section>
        <h2>4. Con quién los compartimos</h2>
        <p>Solo con los proveedores necesarios para operar el servicio:</p>
        <ul>
          <li><strong>Supabase</strong>: base de datos y autenticación.</li>
          <li><strong>PayPal</strong>: pagos y suscripciones.</li>
          <li><strong>Resend</strong>: envío de correos.</li>
          <li><strong>Vercel y Cloudflare</strong>: alojamiento y red del sitio.</li>
          <li><strong>Divisa.do</strong>: tasa de cambio USD/DOP (no recibe datos personales).</li>
          <li><strong>Twilio</strong>: envío de SMS, solo si el Negocio activa los recordatorios por SMS.</li>
        </ul>
        <p>
          Estos proveedores pueden estar fuera de la República Dominicana, por lo que tus datos pueden tratarse en
          otros países. Cada Negocio ve los datos de sus propios clientes y no los de otros negocios.
        </p>
      </section>

      <section>
        <h2>5. Cuánto tiempo los conservamos</h2>
        <p>
          Mientras la cuenta esté activa o sea necesario para prestar el servicio. Al cerrar una cuenta de Negocio
          eliminamos sus datos, salvo lo que la ley nos obligue a guardar (por ejemplo, registros de facturación).
          Los registros técnicos de límite de solicitudes se borran en poco tiempo.
        </p>
      </section>

      <section>
        <h2>6. Tus derechos</h2>
        <p>
          Puedes pedir acceso, rectificación, actualización o supresión de tus datos, y oponerte a su uso, escribiendo
          a <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>. Si eres cliente de un Negocio, también puedes
          dirigirte a él, que decide sobre tus datos de reserva. Respondemos en un plazo razonable y, si no estás
          conforme, puedes acudir a la autoridad competente en la República Dominicana.
        </p>
      </section>

      <section>
        <h2>7. Seguridad</h2>
        <p>
          Usamos conexiones cifradas, control de acceso por negocio y claves protegidas en el servidor. Ningún
          sistema es infalible; si ocurre una brecha que te afecte, te lo haremos saber.
        </p>
      </section>

      <section>
        <h2>8. Cookies</h2>
        <p>
          Usamos solo las cookies necesarias para mantener tu sesión iniciada. No usamos cookies de publicidad ni de
          seguimiento de terceros.
        </p>
      </section>

      <section>
        <h2>9. Menores y cambios</h2>
        <p>
          Agendalo no está dirigido a menores de edad. Si actualizamos esta política, cambiaremos la fecha de arriba
          y, si el cambio es importante, te avisaremos.
        </p>
      </section>
    </LegalPage>
  );
}
