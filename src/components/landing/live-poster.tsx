"use client";

import { useMemo, useState } from "react";

// Negocio de demostración: "Barbería Los Primos" no es un cliente real.
const SERVICES = [
  { id: "corte", name: "Corte", price: 500, minutes: 30 },
  { id: "barba", name: "Corte + barba", price: 800, minutes: 45 },
  { id: "recorte", name: "Recorte de barba", price: 350, minutes: 20 },
];

const TIMES = ["9:00 AM", "10:30 AM", "1:00 PM", "3:30 PM", "5:00 PM"];

const DAY_FMT = new Intl.DateTimeFormat("es-DO", { weekday: "long" });
const DATE_FMT = new Intl.DateTimeFormat("es-DO", { day: "numeric", month: "short" });

function nextDays(count: number) {
  const days: Date[] = [];
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  while (days.length < count) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0) days.push(new Date(d)); // cerrado los domingos
  }
  return days;
}

function Choice({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`min-h-11 px-3 text-sm font-semibold transition-[background-color,color,transform] duration-150 hover:-translate-y-0.5 active:translate-y-px ${
        selected
          ? "bg-ink text-paper"
          : "bg-paper/70 text-ink hover:bg-paper"
      }`}
    >
      {children}
    </button>
  );
}

export function LivePoster() {
  const days = useMemo(() => nextDays(5), []);
  const [serviceId, setServiceId] = useState(SERVICES[1].id);
  const [dayIndex, setDayIndex] = useState(0);
  const [time, setTime] = useState(TIMES[3]);
  const [printKey, setPrintKey] = useState(0);

  const service = SERVICES.find((s) => s.id === serviceId)!;
  const day = days[dayIndex];
  const reprint = (fn: () => void) => {
    fn();
    setPrintKey((k) => k + 1);
  };

  return (
    <div className="bg-pink text-ink flex flex-col h-full">
      <div className="px-5 pt-5 sm:px-8 sm:pt-7 flex items-baseline justify-between gap-4">
        <p className="font-display text-2xl sm:text-3xl">Barbería Los Primos</p>
      </div>

      <div
        key={printKey}
        className="reprint px-5 sm:px-8 pt-6 pb-6 flex-1"
        aria-live="polite"
        aria-atomic="true"
      >
        <p className="font-display text-[clamp(3rem,6.2vw,6rem)] break-words">{service.name}</p>
        <p className="font-display text-[clamp(3rem,6.2vw,6rem)] mt-1">
          {DAY_FMT.format(day)} {day.getDate()}
        </p>
        <p className="font-display text-[clamp(3rem,6.2vw,6rem)] mt-1">
          <span className="marker">{time}</span>
        </p>
        <p className="mt-4 text-base font-semibold tabular">
          RD${service.price.toLocaleString("es-DO")} · {service.minutes} min · Calle Duarte 41, Santiago
        </p>
        <p className="mt-1 text-sm">Negocio de ejemplo. Toca otro servicio, día u hora.</p>
      </div>

      <div className="px-5 pb-5 sm:px-8 sm:pb-7 space-y-3">
        <fieldset>
          <legend className="text-sm font-semibold mb-1.5">Servicio</legend>
          <div className="flex flex-wrap gap-1.5">
            {SERVICES.map((s) => (
              <Choice key={s.id} selected={s.id === serviceId} onClick={() => reprint(() => setServiceId(s.id))}>
                {s.name}
              </Choice>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-sm font-semibold mb-1.5">Día</legend>
          <div className="flex flex-wrap gap-1.5">
            {days.map((d, i) => (
              <Choice key={d.toISOString()} selected={i === dayIndex} onClick={() => reprint(() => setDayIndex(i))}>
                <span className="capitalize">{DAY_FMT.format(d).slice(0, 3)}</span>{" "}
                <span className="tabular">{DATE_FMT.format(d)}</span>
              </Choice>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-sm font-semibold mb-1.5">Hora</legend>
          <div className="flex flex-wrap gap-1.5">
            {TIMES.map((t) => (
              <Choice key={t} selected={t === time} onClick={() => reprint(() => setTime(t))}>
                <span className="tabular">{t}</span>
              </Choice>
            ))}
          </div>
        </fieldset>
      </div>
    </div>
  );
}
