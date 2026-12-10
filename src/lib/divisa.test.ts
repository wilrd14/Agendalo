import { afterEach, describe, expect, it, vi } from "vitest";
import {
  __resetDivisaCache,
  getBancoCentralUsdRate,
  pickBancoCentral,
  resolveConversionRate,
} from "./divisa";

const BCRD = {
  kind: "reference",
  entityId: "bcrd",
  entityName: "Banco Central de la República Dominicana",
  buy: "60.48000000",
  sell: "61.17000000",
  stale: false,
  effectiveDate: "2026-12-02",
};

function mockFetch(...responses: { status: number; body?: unknown }[]) {
  const fn = vi.fn();
  for (const r of responses) {
    fn.mockResolvedValueOnce(new Response(JSON.stringify(r.body ?? {}), { status: r.status }));
  }
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  __resetDivisaCache();
});

describe("pickBancoCentral", () => {
  it("toma la venta del Banco Central", () => {
    const r = pickBancoCentral([{ kind: "commercial", entityName: "Banco Popular", sell: "62" }, BCRD]);
    expect(r).toEqual({ rate: 61.17, source: BCRD.entityName, date: "2026-12-02" });
  });

  it("usa la compra si no hay venta", () => {
    expect(pickBancoCentral([{ ...BCRD, sell: null }])?.rate).toBe(60.48);
  });

  it("ignora tasas vencidas, comerciales o inválidas", () => {
    expect(pickBancoCentral([{ ...BCRD, stale: true }])).toBeNull();
    expect(pickBancoCentral([{ ...BCRD, kind: "commercial" }])).toBeNull();
    expect(pickBancoCentral([{ ...BCRD, sell: "0", buy: null }])).toBeNull();
    expect(pickBancoCentral([])).toBeNull();
  });
});

describe("getBancoCentralUsdRate", () => {
  it("envía la key como Bearer y guarda la tasa en caché", async () => {
    vi.stubEnv("DIVISA_API_KEY", "k");
    const fetch = mockFetch({ status: 200, body: { data: [BCRD] } });
    expect((await getBancoCentralUsdRate())?.rate).toBe(61.17);
    expect((await getBancoCentralUsdRate())?.rate).toBe(61.17);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer k");
  });

  it("reintenta sin key si la key es rechazada", async () => {
    vi.stubEnv("DIVISA_API_KEY", "mala");
    const fetch = mockFetch({ status: 401 }, { status: 200, body: { data: [BCRD] } });
    expect((await getBancoCentralUsdRate())?.rate).toBe(61.17);
    expect(fetch.mock.calls[1][1].headers.Authorization).toBeUndefined();
  });

  it("devuelve null si la API falla, sin lanzar", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("timeout")));
    expect(await getBancoCentralUsdRate()).toBeNull();
  });
});

describe("resolveConversionRate", () => {
  it("prefiere la tasa que fijó el dueño", async () => {
    const fetch = mockFetch();
    expect(await resolveConversionRate(58.5)).toEqual({ rate: 58.5, auto: null });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sin tasa manual usa la del Banco Central", async () => {
    mockFetch({ status: 200, body: { data: [BCRD] } });
    const r = await resolveConversionRate(null);
    expect(r.rate).toBe(61.17);
    expect(r.auto?.source).toBe(BCRD.entityName);
  });

  it("sin tasa manual ni Divisa devuelve 0", async () => {
    mockFetch({ status: 503 });
    expect((await resolveConversionRate(0)).rate).toBe(0);
  });
});
