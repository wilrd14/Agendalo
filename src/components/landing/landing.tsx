import Image from "next/image";
import Link from "next/link";
import { LandingMotion } from "./landing-motion";
import "./landing.css";

const ROOT_ID = "landing";

type Bubble = { text: string; time?: string; at: number; kind?: "me" | "day" | "seen" };

const HERO_CHAT: Bubble[] = [
  { text: "Jueves", at: 0, kind: "day" },
  { text: "Buenas, ¿tienes hueco el sábado para un corte?", time: "22:47", at: 0 },
  { text: "Sí. ¿A qué hora te sirve?", time: "23:31", at: 0.28, kind: "me" },
  { text: "En la mañana temprano", time: "23:58", at: 0.56 },
];

// Los "at" son el --sc-p del acto 3 en el que aparece cada mensaje.
const RACE_CHAT: Bubble[] = [
  { text: "Jueves", at: 0, kind: "day" },
  { text: "Buenas, ¿tienes hueco el sábado para un corte?", time: "22:47", at: 0 },
  { text: "Sí. ¿A qué hora te sirve?", time: "23:31", at: 0.05, kind: "me" },
  { text: "En la mañana temprano", time: "23:58", at: 0.1 },
  { text: "Viernes", at: 0.16, kind: "day" },
  { text: "Tengo 9:00 y 10:30", time: "07:05", at: 0.16, kind: "me" },
  { text: "Déjame ver y te digo", time: "09:40", at: 0.22 },
  { text: "La de 10:30", time: "13:12", at: 0.29 },
  { text: "Perdona, esa ya la cogieron. ¿A las 11:00?", time: "13:50", at: 0.37, kind: "me" },
  { text: "Ok dale", time: "14:30", at: 0.43 },
  { text: "Listo. Mándame RD$200 para separarla", time: "14:31", at: 0.48, kind: "me" },
  { text: "¿Pudiste transferir?", time: "20:15", at: 0.53, kind: "me" },
  { text: "Sábado", at: 0.6, kind: "day" },
  { text: "¿Sigue en pie lo de las 11?", time: "08:02", at: 0.6, kind: "me" },
  { text: "Visto", at: 0.64, kind: "seen" },
];

const INBOX = [
  { who: "Mari", time: "21:14", text: "¿Abren el domingo?", unread: 2 },
  { who: "Luis", time: "20:51", text: "¿Cuánto es el tinte? Y si me hacen la barba también", unread: 1 },
  { who: "+1 829 ••• 4410", time: "19:30", text: "Hola, buenas. Quería saber si…", unread: 3 },
];

const LEDGER: { hand: string; link: string; note?: string }[] = [
  { hand: "Contestas a las once de la noche, porque si no, se va con otro.", link: "Tu página contesta a cualquier hora, con tus horarios reales." },
  { hand: "Anotas la cita en una libreta y rezas para no dar la misma hora dos veces.", link: "Solo ofrece las horas libres. La cita entra sola a tu agenda." },
  { hand: "Le escribes el viernes para recordarle que viene.", link: "Tu cliente recibe su confirmación y su recordatorio por email." },
  { hand: "Mandas tu número de cuenta y esperas el comprobante.", link: "Ve tus datos bancarios al confirmar, o paga con PayPal.", note: "PayPal y depósitos: plan Pro." },
  { hand: "Si no llega, esa hora se perdió.", link: "Pides un depósito y la hora queda garantizada." },
];

const PLANS = [
  {
    id: "basic", name: "Basic", for: "Para el negocio que atiende solo.", dop: "RD$5,600", usd: "US$90",
    features: ["Hasta 50 citas al mes", "1 empleado", "Tu página pública de reservas", "Confirmaciones y recordatorios por email", "Pago por transferencia bancaria"],
  },
  {
    id: "pro", name: "Pro", for: "Para el negocio con equipo y cobro online.", dop: "RD$11,200", usd: "US$180",
    features: ["Citas ilimitadas", "Hasta 5 empleados, cada uno con su horario", "Cobro online con PayPal", "Depósito para garantizar cada cita", "Reportes de pagos en CSV y PDF"],
  },
];

const SOCIAL = [
  { label: "GitHub", href: "https://github.com/wilrd14" },
  { label: "Instagram", href: "https://instagram.com/wilrd14" },
  { label: "X", href: "https://x.com/wilrd14" },
  { label: "TikTok", href: "https://tiktok.com/@wilrd14" },
];

function Chat({ items, label, initial }: { items: Bubble[]; label: string; initial?: boolean }) {
  return (
    <ol className="chat" aria-label={label}>
      {items.map((b, i) => (
        <li
          key={i}
          data-at={b.at}
          className={[b.kind, initial && b.at === 0 ? "is-on is-in" : ""].filter(Boolean).join(" ") || undefined}
        >
          {b.text}
          {b.time && <time>{b.time}</time>}
        </li>
      ))}
    </ol>
  );
}

function Divider({ labels }: { labels: React.ReactNode }) {
  return (
    <div className="divider" aria-hidden="true">
      <div className="divider__line" />
      <span className="wordmark">Agendalo</span>
      <div className="divider__labels">{labels}</div>
    </div>
  );
}

export function Landing() {
  return (
    <div id={ROOT_ID} className="sc-landing">
      <main id="top">
        {/* 1 · Reconocimiento: la misma petición del sábado a los dos lados */}
        <section className="hero" data-sc-act="pin" data-sc-span="2" aria-labelledby="hero-title">
          <div data-sc-stage className="split" data-split="hero">
            <div className="side side--chat on-night">
              <Image
                className="plate" data-sc-parallax="-1.4" src="/landing/calle-las-damas.webp"
                width={1600} height={1200} sizes="(max-width: 760px) 100vw, 50vw" alt=""
                loading="eager"
              />
              <div className="chat-col">
                <p className="display">Cada cita, una conversación.</p>
                <Chat items={HERO_CHAT} label="Ejemplo de conversación por chat" initial />
              </div>
            </div>
            <div className="side side--app">
              <Image
                className="plate" data-sc-parallax="-0.7" src="/landing/calle-dominicana-esquina.webp"
                width={1600} height={1066} sizes="46vw" alt="Esquina de la Zona Colonial de Santo Domingo"
              />
              <div className="app-col">
                <h1 className="display" id="hero-title">Tus clientes reservan solos.</h1>
                <p className="lede">Tu página de reservas y cobros. Compartes un enlace y tus clientes eligen servicio, día y hora.</p>
                <div className="cta-row">
                  <Link className="btn" href="/register">Empieza gratis</Link>
                  <p>14 días gratis para configurar tu negocio. El cobro por PayPal requiere Pro vigente.</p>
                </div>
              </div>
              <Link className="quiet-link login" href="/login">Entrar</Link>
            </div>
            <p className="linkchip" data-sc-parallax="0.5" aria-hidden="true">agendalo.dev/losprimos</p>
            <Divider labels={<><span>Por chat</span><span>Con Agendalo</span></>} />
            <a className="wordmark mark-mobile" href="#top">Agendalo</a>
          </div>
        </section>

        {/* 2 · Cansancio: se lee, no se ancla. El silencio antes de la carrera. */}
        <section className="ledger" aria-label="Lo que haces a mano y lo que hace tu página">
          <div className="ledger__row ledger__head" data-sc-in data-sc-stagger="60">
            <h2 className="display">Lo que haces a mano</h2>
            <h2 className="display">Lo que hace tu enlace</h2>
          </div>
          {LEDGER.map((row) => (
            <div key={row.hand} className="ledger__row" data-sc-in data-sc-stagger="60">
              <p>{row.hand}</p>
              <p>
                {row.link}
                {row.note && <small>{row.note}</small>}
              </p>
            </div>
          ))}
        </section>

        {/* 3 · Tensión → alivio (el pico): el divisor pesa lo que pesa el chat */}
        <section className="race" data-sc-act="pin" data-sc-span="4.4" aria-label="La misma cita por chat y con Agendalo">
          <div data-sc-stage className="split" data-split="race">
            <div className="side side--chat on-night">
              <div className="chat-col">
                <p className="display">Una cita. Once mensajes.</p>
                <p className="inbox__title">Sin contestar</p>
                <ul className="inbox" aria-label="Ejemplo: otros chats esperando respuesta">
                  {INBOX.map((m) => (
                    <li key={m.who}>
                      <b>{m.who}</b>
                      <time>{m.time}</time>
                      <span>{m.text}</span>
                      <i>{m.unread}</i>
                    </li>
                  ))}
                </ul>
                <Chat items={RACE_CHAT} label="Ejemplo: la conversación completa por chat" />
              </div>
              <p className="example">Ejemplo: una barbería y dos clientes buscando el mismo sábado.</p>
            </div>

            <div className="side side--app">
              <div className="app-stack">
                <div className="booking" aria-label="Ejemplo: reserva en la página de Barbería Los Primos">
                  <header><b>Barbería Los Primos</b><span>agendalo.dev/losprimos</span></header>
                  <div className="step step--service">
                    <h3>Servicio</h3>
                    <ul className="opts">
                      <li className="pick" data-tap="0.1">Corte · 30 min · RD$500</li>
                      <li>Corte y barba · 45 min</li>
                      <li>Cerquillo · 15 min</li>
                    </ul>
                  </div>
                  <div className="step">
                    <h3>Día</h3>
                    <ul className="opts">
                      <li>Jue 10</li><li>Vie 11</li><li className="pick" data-tap="0.2">Sáb 12</li><li>Lun 14</li>
                    </ul>
                  </div>
                  <div className="step">
                    <h3>Hora libre</h3>
                    <ul className="opts">
                      <li>9:00</li><li className="pick" data-tap="0.3">10:30</li><li>11:00</li><li>15:30</li>
                    </ul>
                  </div>
                  <div className="step">
                    <h3>Tus datos</h3>
                    <p className="step__note" data-tap-note="0.4">Carla Méndez · por email</p>
                  </div>
                  <div className="step step--deposit">
                    <h3>Depósito</h3>
                    <p className="step__note">RD$200 por transferencia. El resto, en el local.</p>
                  </div>
                  <div className="step">
                    <span className="btn" data-tap="0.5">Confirmar cita</span>
                  </div>
                  <div className="stamp" data-sc-reveal="iris" data-sc-reveal-at="0.54 0.62">
                    <p className="display">Cita confirmada</p>
                    <dl>
                      <dt>Sábado 12</dt><dd>10:30</dd>
                      <dt>Servicio</dt><dd>Corte</dd>
                      <dt>Depósito</dt><dd>RD$200</dd>
                    </dl>
                  </div>
                </div>

                <div className="agenda" aria-label="Ejemplo: tu agenda del sábado">
                  <h3>Tu agenda · sábado 12</h3>
                  <ol>
                    <li><b>9:30</b><span>Juan P.</span></li>
                    <li><b>10:00</b><span>Pedro A.</span></li>
                    <li data-fill="0.3" className="free"><b>10:30</b><span /></li>
                    <li className="free"><b>11:00</b><span>Libre</span></li>
                    <li><b>11:30</b><span>Ramón</span></li>
                    <li><b>12:00</b><span>Ana R.</span></li>
                  </ol>
                </div>
              </div>

              <div className="resolve">
                <h2 className="display">Mientras contestabas, ya reservó.</h2>
                <p>Comparte tu enlace en Instagram, en tu estado o en la puerta. Lo demás se agenda solo.</p>
                <Link className="btn" href="/register" tabIndex={-1}>Empieza gratis</Link>
              </div>
            </div>

            <Divider labels={<><span data-count="msgs">1 mensaje</span><span className="tally" data-count="taps">0 toques</span></>} />
          </div>
        </section>

        {/* 4 · Decisión: el papel ganó y se queda */}
        <section className="plans" id="precios" aria-labelledby="precios-titulo">
          <h2 className="display" id="precios-titulo" data-sc-in>Dos planes. Un enlace.</h2>
          <p data-sc-in>Una suscripción mensual. Empiezas con 14 días gratis. El cobro por PayPal está disponible al activar Pro, y puedes cancelar cuando quieras.</p>
          <div className="plans__grid" data-sc-in data-sc-stagger="70">
            {PLANS.map((plan) => (
              <article key={plan.id} className={`plan plan--${plan.id}`} aria-labelledby={`plan-${plan.id}`}>
                <h3 className="display" id={`plan-${plan.id}`}>{plan.name}</h3>
                <p className="for">{plan.for}</p>
                <p className="display price">{plan.dop}<span> /mes</span></p>
                <p className="usd">Se cobra {plan.usd} al mes; el monto en pesos es aproximado. Si en tu país aplica impuesto, se suma al pagar.</p>
                <ul>
                  {plan.features.map((f) => <li key={f}>{f}</li>)}
                </ul>
                <Link className="btn" href="/register">Empieza gratis</Link>
              </article>
            ))}
          </div>
          <footer className="foot">
            <p>Agendalo · Santo Domingo · <Link href="/login">Entrar</Link> · <Link href="/terminos">Términos</Link> · <Link href="/privacidad">Privacidad</Link></p>
            <p>
              Hecho por Williams R. Villavizar Hdez.
              {SOCIAL.map((s) => (
                <span key={s.label}>
                  {" · "}
                  <a href={s.href} rel="me noopener noreferrer" target="_blank">{s.label}</a>
                </span>
              ))}
            </p>
          </footer>
        </section>
      </main>
      <LandingMotion rootId={ROOT_ID} />
    </div>
  );
}
