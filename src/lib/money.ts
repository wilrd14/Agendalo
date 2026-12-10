const SYMBOLS: Record<string, string> = {
  DOP: "RD$",
  USD: "US$",
  EUR: "€",
};

/**
 * Formats a money amount with its currency symbol and fixed 2 decimals
 * ("RD$1,500.00", "US$85.00"). Unknown currencies fall back to the code.
 */
export function formatMoney(amount: number | string, currency: string = "DOP"): string {
  const n = Number(amount);
  const value = Number.isFinite(n) ? n : 0;
  const formatted = value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const code = (currency || "DOP").toUpperCase();
  const symbol = SYMBOLS[code];
  return symbol ? `${symbol}${formatted}` : `${formatted} ${code}`;
}

export interface MoneyLike {
  amount: number | string;
  currency: string | null | undefined;
  /** Si viene, solo cuentan los "completed" (fuera pending, failed y refunded). */
  status?: string | null;
}

export interface CurrencyTotal {
  currency: string;
  amount: number;
}

/**
 * Suma montos por moneda: nunca mezcla DOP con USD. Orden estable: DOP,
 * USD y luego el resto alfabético.
 */
export function totalsByCurrency(
  items: MoneyLike[],
  fallbackCurrency: string = "DOP"
): CurrencyTotal[] {
  const map = new Map<string, number>();
  for (const item of items) {
    if (item.status !== undefined && item.status !== "completed") continue;
    const code = (item.currency || fallbackCurrency).toUpperCase();
    const n = Number(item.amount);
    map.set(code, (map.get(code) ?? 0) + (Number.isFinite(n) ? n : 0));
  }
  const rank = (c: string) => (c === "DOP" ? 0 : c === "USD" ? 1 : 2);
  return [...map.entries()]
    .map(([currency, amount]) => ({
      currency,
      amount: Math.round(amount * 100) / 100,
    }))
    .sort(
      (a, b) =>
        rank(a.currency) - rank(b.currency) ||
        a.currency.localeCompare(b.currency)
    );
}

/** "RD$800.00 · US$16.66"; sin montos, el cero de la moneda por defecto. */
export function formatTotals(
  totals: CurrencyTotal[],
  fallbackCurrency: string = "DOP"
): string {
  if (totals.length === 0) return formatMoney(0, fallbackCurrency);
  return totals.map((t) => formatMoney(t.amount, t.currency)).join(" · ");
}
