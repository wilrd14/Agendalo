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
