/**
 * Formato de dinero para la reserva pública. El monto siempre lleva su
 * moneda delante (RD$, US$) para que el cliente no tenga que adivinarla.
 */
const PREFIX: Record<string, string> = {
  DOP: "RD$",
  USD: "US$",
};

export function formatMoney(amount: number, currency: string): string {
  const value = Number(amount);
  const hasCents = Math.round(value * 100) % 100 !== 0;
  const formatted = value.toLocaleString("es-DO", {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  });
  const prefix = PREFIX[currency?.toUpperCase?.() ?? ""];
  return prefix ? `${prefix}${formatted}` : `${formatted} ${currency}`;
}

/** Equivalente en USD con la misma fórmula que usa el servidor al cobrar por PayPal. */
export function usdEquivalent(amount: number, conversionRate: number): number | null {
  if (!Number.isFinite(conversionRate) || conversionRate <= 0) return null;
  return Number((Number(amount) / conversionRate).toFixed(2));
}

export function formatUsd(amount: number): string {
  return `US$${amount.toLocaleString("es-DO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Tamaño del nombre del negocio en display: cabe en dos líneas a cualquier
 * ancho. El ancho de un carácter de Archivo condensado (wdth 62, 900) ronda
 * 0.46em; se reparte el nombre en dos líneas y se ajusta al ancho de la vista.
 */
export function displayNameSize(name: string, maxRem = 10, widthVw = 90): string {
  const longestWord = Math.max(...name.split(/\s+/).map((w) => w.length));
  const perLine = Math.max(4, longestWord, Math.ceil(name.length / 2) + 2);
  const vw = widthVw / (perLine * 0.46);
  return `min(${vw.toFixed(2)}vw, ${maxRem}rem)`;
}
