"use client";

import { useState } from "react";
import { SITE_HOST } from "@/lib/utils";
import { useRouter } from "next/navigation";
import { useSupabaseBrowser } from "@/lib/use-supabase-browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Check } from "lucide-react";

const DAYS = [
  { value: 1, label: "Lunes" },
  { value: 2, label: "Martes" },
  { value: 3, label: "Miércoles" },
  { value: 4, label: "Jueves" },
  { value: 5, label: "Viernes" },
  { value: 6, label: "Sábado" },
  { value: 0, label: "Domingo" },
];

type DayState = {
  active: boolean;
  start: string;
  end: string;
};

export default function OnboardingForm({
  userId,
  userEmail,
}: {
  userId: string;
  userEmail: string;
}) {
  const router = useRouter();
  const supabase = useSupabaseBrowser();

  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);

  // Step 1: Business info
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");

  // Step 2: Availability
  const [days, setDays] = useState<Record<number, DayState>>(() => {
    const init: Record<number, DayState> = {};
    DAYS.forEach((d) => {
      init[d.value] = { active: false, start: "09:00", end: "18:00" };
    });
    return init;
  });

  const [slug, setSlug] = useState("");

  const toggleDay = (dayValue: number) => {
    setDays((prev) => ({
      ...prev,
      [dayValue]: { ...prev[dayValue], active: !prev[dayValue].active },
    }));
  };

  const updateDayTime = (
    dayValue: number,
    field: "start" | "end",
    value: string
  ) => {
    setDays((prev) => ({
      ...prev,
      [dayValue]: { ...prev[dayValue], [field]: value },
    }));
  };

  const slugify = (str: string) => {
    return str
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)+/g, "");
  };

  const handleNameChange = (val: string) => {
    setName(val);
    if (!slug) setSlug(slugify(val));
  };

  const handleSubmit = async () => {
    setLoading(true);
    try {
      const finalSlug = slug || slugify(name);

      // Check slug availability
      const { data: existing } = await supabase
        .from("businesses")
        .select("id")
        .eq("slug", finalSlug)
        .maybeSingle();

      if (existing) {
        toast.error("Esa URL ya está en uso. Prueba otra.");
        setStep(3);
        setLoading(false);
        return;
      }

      // Create business
      const { data: business, error: bizError } = await supabase
        .from("businesses")
        .insert({
          owner_id: userId,
          name,
          slug: finalSlug,
          description: description || null,
          phone,
          email: userEmail,
          address: address || null,
        })
        .select()
        .single();

      if (bizError) throw bizError;

      // Insert availability for active days
      const activeDays = DAYS.filter((d) => days[d.value]?.active);
      if (activeDays.length > 0) {
        const availabilityRows = activeDays.map((d) => ({
          business_id: business.id,
          day_of_week: d.value,
          start_time: days[d.value].start,
          end_time: days[d.value].end,
          is_active: true,
        }));

        const { error: availError } = await supabase
          .from("availability")
          .insert(availabilityRows);

        if (availError) throw availError;
      }

      toast.success("¡Negocio creado exitosamente!");
      router.push("/overview");
      router.refresh();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al crear el negocio";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const STEPS = ["Tu negocio", "Horarios y enlace", "Revisar"];
  const activeDays = DAYS.filter((d) => days[d.value]?.active);

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-8">
        <h1 className="font-display text-5xl text-foreground md:text-6xl">
          Crea tu negocio
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Tres pasos y tu página de reservas queda lista para compartir.
        </p>
      </div>

      {/* Indicador de pasos */}
      <ol aria-label="Pasos" className="mb-8 grid grid-cols-3 gap-2">
        {STEPS.map((label, idx) => {
          const n = idx + 1;
          const done = step > n;
          const current = step === n;
          return (
            <li key={label} aria-current={current ? "step" : undefined} className="min-w-0">
              <span
                aria-hidden="true"
                className={`block h-1.5 ${step >= n ? "bg-foreground" : "bg-tone-2"}`}
              />
              <span
                className={`mt-2 flex items-center gap-1.5 text-xs sm:text-sm ${
                  current ? "font-semibold text-foreground" : "text-muted-foreground"
                }`}
              >
                <span className="tabular">
                  {done ? <Check aria-hidden="true" className="h-3.5 w-3.5" /> : n}
                </span>
                <span className="truncate">{label}</span>
                {done && <span className="sr-only">(completado)</span>}
              </span>
            </li>
          );
        })}
      </ol>

      {/* Paso 1: datos del negocio */}
      {step === 1 && (
        <section aria-labelledby="ob-step-1" className="bg-card p-4 sm:p-6">
          <h2 id="ob-step-1" className="text-lg font-bold text-foreground">
            Datos del negocio
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Esta información aparecerá en tu página pública.
          </p>
          <div className="mt-6 space-y-5">
            <div className="space-y-2">
              <Label htmlFor="name">Nombre del negocio *</Label>
              <Input
                id="name"
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="Ej: Barbería El Corte"
                autoComplete="organization"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">Descripción</Label>
              <Textarea
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe brevemente tu negocio y servicios"
                rows={3}
              />
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="phone">Teléfono de contacto *</Label>
                <Input
                  id="phone"
                  type="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1 809 000 0000"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="address">Dirección (opcional)</Label>
                <Input
                  id="address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Dirección de tu negocio"
                />
              </div>
            </div>
          </div>
          <div className="mt-6 flex justify-end border-t border-border pt-5">
            <Button disabled={!name || !phone} onClick={() => setStep(2)}>
              Continuar <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </section>
      )}

      {/* Paso 2: horarios y enlace */}
      {step === 2 && (
        <section aria-labelledby="ob-step-2" className="bg-card p-4 sm:p-6">
          <h2 id="ob-step-2" className="text-lg font-bold text-foreground">
            Horarios de atención
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Marca los días y horas en que atiendes. Tus clientes solo podrán
            reservar dentro de estos horarios.
          </p>
          <ul className="mt-4 divide-y divide-border">
            {DAYS.map((d) => {
              const state = days[d.value];
              const checkboxId = `ob-day-${d.value}`;
              return (
                <li
                  key={d.value}
                  className="grid grid-cols-[minmax(0,1fr)] items-center gap-x-4 gap-y-2 py-3 sm:grid-cols-[9rem_minmax(0,1fr)]"
                >
                  <label htmlFor={checkboxId} className="flex cursor-pointer items-center gap-3">
                    <input
                      id={checkboxId}
                      type="checkbox"
                      checked={state?.active}
                      onChange={() => toggleDay(d.value)}
                      className="size-4 shrink-0 accent-primary"
                    />
                    <span
                      className={`font-semibold ${state?.active ? "text-foreground" : "text-muted-foreground"}`}
                    >
                      {d.label}
                    </span>
                  </label>
                  {state?.active ? (
                    <div className="flex flex-wrap items-center gap-2 pl-7 sm:pl-0">
                      <Input
                        type="time"
                        aria-label={`${d.label}, desde`}
                        value={state.start}
                        onChange={(e) => updateDayTime(d.value, "start", e.target.value)}
                        className="w-32 tabular"
                      />
                      <span aria-hidden="true" className="text-muted-foreground">a</span>
                      <Input
                        type="time"
                        aria-label={`${d.label}, hasta`}
                        value={state.end}
                        onChange={(e) => updateDayTime(d.value, "end", e.target.value)}
                        className="w-32 tabular"
                      />
                    </div>
                  ) : (
                    <p className="pl-7 text-sm text-muted-foreground sm:pl-0">Cerrado</p>
                  )}
                </li>
              );
            })}
          </ul>

          <div className="mt-6 space-y-2 border-t border-border pt-5">
            <Label htmlFor="slug">Tu enlace público</Label>
            <div className="flex items-stretch">
              <span className="flex items-center border border-r-0 border-input bg-tone-1 px-3 text-sm text-muted-foreground">
                {SITE_HOST}/
              </span>
              <Input
                id="slug"
                value={slug}
                onChange={(e) => setSlug(slugify(e.target.value))}
                placeholder="mi-negocio"
                aria-describedby="slug-hint"
                autoCapitalize="none"
                spellCheck={false}
                className="min-w-0 flex-1"
              />
            </div>
            <p id="slug-hint" className="text-sm text-muted-foreground">
              Es el enlace que compartirás con tus clientes para que reserven.
            </p>
          </div>

          <div className="mt-6 flex justify-between gap-3 border-t border-border pt-5">
            <Button variant="ghost" onClick={() => setStep(1)}>
              <ChevronLeft className="h-4 w-4" /> Atrás
            </Button>
            <Button disabled={!slug} onClick={() => setStep(3)}>
              Revisar <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </section>
      )}

      {/* Paso 3: revisar y confirmar */}
      {step === 3 && (
        <section aria-labelledby="ob-step-3" className="bg-card p-4 sm:p-6">
          <h2 id="ob-step-3" className="text-lg font-bold text-foreground">
            Revisa tu configuración
          </h2>
          <dl className="mt-4 divide-y divide-border">
            <div className="grid gap-1 py-4 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4">
              <dt className="text-sm text-muted-foreground">Negocio</dt>
              <dd className="min-w-0 space-y-1">
                <p className="font-semibold text-foreground">{name}</p>
                {description && (
                  <p className="text-sm text-muted-foreground">{description}</p>
                )}
                <p className="text-sm text-muted-foreground tabular">Tel. {phone}</p>
                {address && (
                  <p className="text-sm text-muted-foreground">{address}</p>
                )}
              </dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4">
              <dt className="text-sm text-muted-foreground">Enlace público</dt>
              <dd className="min-w-0 break-all font-semibold text-foreground">
                <span className="marker">
                  {SITE_HOST}/{slug}
                </span>
              </dd>
            </div>
            <div className="grid gap-1 py-4 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4">
              <dt className="text-sm text-muted-foreground">Horarios</dt>
              <dd className="min-w-0">
                {activeDays.length > 0 ? (
                  <ul className="space-y-1">
                    {activeDays.map((d) => (
                      <li key={d.value} className="flex gap-3 text-sm text-foreground">
                        <span className="w-24 shrink-0">{d.label}</span>
                        <span className="tabular">
                          {days[d.value].start} a {days[d.value].end}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p role="status" className="border-l-2 border-destructive pl-3 text-sm text-foreground">
                    No has marcado ningún día. Tus clientes no podrán reservar
                    hasta que agregues un horario.
                  </p>
                )}
              </dd>
            </div>
          </dl>
          <div className="mt-2 flex justify-between gap-3 border-t border-border pt-5">
            <Button variant="ghost" onClick={() => setStep(2)}>
              <ChevronLeft className="h-4 w-4" /> Atrás
            </Button>
            <Button size="lg" onClick={handleSubmit} disabled={loading}>
              {loading ? "Creando..." : "Crear negocio"}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
