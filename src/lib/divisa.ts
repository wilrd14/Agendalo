/**
 * Tasa USD→DOP del Banco Central vía Divisa.do (https://divisa.do/docs).
 * Solo servidor: usa DIVISA_API_KEY y nunca debe llegar al navegador.
 *
 * Divisa pide atribución visible («Tasa vía Divisa» con enlace a divisa.do)
 * donde se muestre la tasa, y aclara que es informativa.
 */

export type UsdRate = {
  /** DOP por 1 USD (venta del Banco Central; compra si no hay venta). */
  rate: number;
  source: string;
  /** Fecha de la tasa (YYYY-MM-DD) según la fuente. */
  date: string | null;
};

type DivisaRate = {
  kind?: string;
  entityId?: string;
  entityName?: string;
  buy?: string | null;
  sell?: string | null;
  stale?: boolean;
  effectiveDate?: string | null;
};

const API = "https://api.divisa.do/v1/rates?currency=USD&kind=reference&freshness=current";
const TTL_MS = 60 * 60 * 1000; // la API publica 3 veces al día y limita a 1,000 consultas diarias
const TIMEOUT_MS = 4000;

/** Elige la tasa de referencia del Banco Central de una respuesta de /v1/rates. */
export function pickBancoCentral(data: DivisaRate[]): UsdRate | null {
  const bcrd = data.find(
    (r) =>
      r.kind === "reference" &&
      !r.stale &&
      /banco central|bcrd/i.test(`${r.entityName ?? ""} ${r.entityId ?? ""}`),
  );
  if (!bcrd) return null;
  const rate = Number(bcrd.sell ?? bcrd.buy);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  return { rate, source: bcrd.entityName ?? "Banco Central", date: bcrd.effectiveDate ?? null };
}

let cached: { value: UsdRate | null; at: number } | null = null;

async function request(withKey: boolean): Promise<Response> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const key = process.env.DIVISA_API_KEY;
  if (withKey && key) headers.Authorization = `Bearer ${key}`;
  return fetch(API, { headers, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
}

/**
 * Tasa del día o null si Divisa no responde. Nunca lanza: quien la usa debe
 * caer a la tasa manual del negocio.
 */
export async function getBancoCentralUsdRate(): Promise<UsdRate | null> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;
  let value: UsdRate | null = null;
  try {
    let res = await request(true);
    // Durante el periodo de observación Divisa aún acepta llamadas sin key:
    // una key rechazada no debe dejar a los negocios sin tasa.
    if (res.status === 401 && process.env.DIVISA_API_KEY) {
      console.warn("[divisa] DIVISA_API_KEY rechazada (401); reintento sin key");
      res = await request(false);
    }
    if (res.ok) {
      const body = (await res.json()) as { data?: DivisaRate[] };
      value = pickBancoCentral(body.data ?? []);
    } else {
      console.warn(`[divisa] respuesta ${res.status}`);
    }
  } catch (err) {
    console.warn("[divisa] sin respuesta", err instanceof Error ? err.message : err);
  }
  // Un fallo se recuerda solo 5 minutos para no martillar la API caída.
  cached = { value, at: value ? Date.now() : Date.now() - TTL_MS + 5 * 60 * 1000 };
  return value;
}

/**
 * Tasa efectiva para cobrar en PayPal: la que fijó el dueño si es válida;
 * si no, la del Banco Central del día.
 */
export async function resolveConversionRate(
  manual: number | null | undefined,
): Promise<{ rate: number; auto: UsdRate | null }> {
  const own = Number(manual);
  if (Number.isFinite(own) && own > 0) return { rate: own, auto: null };
  const auto = await getBancoCentralUsdRate();
  return { rate: auto?.rate ?? 0, auto };
}

/** Solo para tests. */
export function __resetDivisaCache() {
  cached = null;
}
