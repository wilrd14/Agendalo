"use client";

import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** "HH:MM" cada `stepMinutes`, en 24 h, de 00:00 a 23:45. */
export function timeOptions(stepMinutes = 15): string[] {
  const out: string[] = [];
  for (let m = 0; m < 24 * 60; m += stepMinutes) {
    const h = String(Math.floor(m / 60)).padStart(2, "0");
    const min = String(m % 60).padStart(2, "0");
    out.push(`${h}:${min}`);
  }
  return out;
}

const OPTIONS = timeOptions(15);

/**
 * Selector de hora en 24 h. Sustituye a <input type="time">, que el navegador
 * pinta en 12 h (09:00 AM) según el idioma del sistema, mientras el resto de
 * la app usa 24 h.
 */
export function TimeSelect({
  value,
  onChange,
  className,
  ...props
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  "aria-label"?: string;
  id?: string;
}) {
  const current = (value ?? "").slice(0, 5);
  const options =
    current && !OPTIONS.includes(current)
      ? [...OPTIONS, current].sort()
      : OPTIONS;
  return (
    <span className={cn("relative inline-flex w-28", className)}>
      <select
        {...props}
        value={current}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full appearance-none border border-input bg-card pl-3 pr-8 text-base tabular outline-none focus-visible:border-foreground focus-visible:outline-2 focus-visible:outline-foreground md:text-sm"
      >
        {options.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
      />
    </span>
  );
}
