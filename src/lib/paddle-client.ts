"use client";

/** Paddle.js (navegador): abre el checkout de una transacción y avisa si se pagó. */
type PaddleEvent = { name?: string };
interface PaddleJs {
  Environment: { set(env: "sandbox"): void };
  Initialize(opts: { token: string; eventCallback: (e: PaddleEvent) => void }): void;
  Checkout: { open(opts: { transactionId: string; customer?: { email: string } }): void };
}
declare global { interface Window { Paddle?: PaddleJs } }

let ready: Promise<PaddleJs> | null = null;
let onDone: ((paid: boolean) => void) | null = null;
let paid = false;

function load(): Promise<PaddleJs> {
  ready ??= new Promise((resolve, reject) => {
    const token = process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN;
    if (!token) return reject(new Error("Falta NEXT_PUBLIC_PADDLE_CLIENT_TOKEN"));
    const script = document.createElement("script");
    script.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
    script.onerror = () => { ready = null; reject(new Error("No cargó Paddle.js")); };
    script.onload = () => {
      const p = window.Paddle!;
      if (process.env.NEXT_PUBLIC_PADDLE_ENV !== "live") p.Environment.set("sandbox");
      p.Initialize({
        token,
        eventCallback: (e) => {
          if (e.name === "checkout.completed") paid = true;
          if (e.name === "checkout.closed") onDone?.(paid);
        },
      });
      resolve(p);
    };
    document.head.appendChild(script);
  });
  return ready;
}

/** Resuelve true si el cliente completó el pago, false si cerró el checkout sin pagar. */
export async function payWithPaddle(transactionId: string, email?: string): Promise<boolean> {
  const paddle = await load();
  paid = false;
  return new Promise((resolve) => {
    onDone = resolve;
    paddle.Checkout.open({ transactionId, ...(email ? { customer: { email } } : {}) });
  });
}
