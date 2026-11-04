"use client";

import { useState, useSyncExternalStore } from "react";
import { useSupabaseBrowser } from "@/lib/use-supabase-browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SettingsSection } from "@/components/settings/settings-section";
import { SITE_HOST } from "@/lib/utils";
import { toast } from "sonner";
import { Save, Copy, Link as LinkIcon } from "lucide-react";
import ImageUpload from "@/components/ui/image-upload";

interface Business {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  phone: string;
  address: string | null;
  email: string;
  primary_color: string;
  secondary_color: string;
  cancellation_hours: number;
  logo_url: string | null;
}

export default function BusinessSettings({
  business,
}: {
  business: Business;
}) {
  const supabase = useSupabaseBrowser();

  const [form, setForm] = useState({
    name: business.name,
    description: business.description ?? "",
    phone: business.phone,
    address: business.address ?? "",
    primary_color: business.primary_color,
    secondary_color: business.secondary_color,
    cancellation_hours: business.cancellation_hours,
    logo_url: business.logo_url,
  });
  const [loading, setLoading] = useState(false);
  // El origen solo existe en el navegador; en el servidor el enlace queda relativo
  // y así el HTML hidrata sin diferencias.
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => ""
  );
  const publicPage = `${origin}/${business.slug}`;

  const handleSave = async () => {
    setLoading(true);
    try {
      const { error } = await supabase
        .from("businesses")
        .update({
          name: form.name,
          description: form.description || null,
          phone: form.phone,
          address: form.address || null,
          primary_color: form.primary_color,
          secondary_color: form.secondary_color,
          cancellation_hours: form.cancellation_hours,
          logo_url: form.logo_url,
        })
        .eq("id", business.id);

      if (error) throw error;
      toast.success("Configuración guardada");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al guardar";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/${business.slug}`
      );
      toast.success("Enlace copiado");
    } catch {
      toast.error("No se pudo copiar el enlace");
    }
  };

  return (
    <>
      <SettingsSection
        id="public-page"
        title="Tu página pública"
        description="Comparte esta URL con tus clientes para que reserven."
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch sm:gap-0">
          <a
            href={publicPage}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-w-0 flex-1 items-center gap-2 border border-input bg-paper px-3 py-2.5 font-semibold text-foreground hover:bg-tone-1"
          >
            <LinkIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="truncate">
              {SITE_HOST}/{business.slug}
            </span>
          </a>
          <Button variant="ink" onClick={copyLink} className="h-auto min-h-10 sm:border-l-0">
            <Copy className="h-4 w-4" /> Copiar enlace
          </Button>
        </div>
      </SettingsSection>

      <SettingsSection
        id="business-info"
        title="Información del negocio"
        description="Lo que tus clientes ven en tu página de reservas."
      >
        <ImageUpload
          businessId={business.id}
          value={form.logo_url}
          label="Logo del negocio"
          aspect="aspect-square"
          onChange={(url) => setForm({ ...form, logo_url: url })}
        />
        <div className="space-y-2">
          <Label htmlFor="b-name">Nombre</Label>
          <Input
            id="b-name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="b-desc">Descripción</Label>
          <Textarea
            id="b-desc"
            value={form.description}
            onChange={(e) =>
              setForm({ ...form, description: e.target.value })
            }
            rows={3}
          />
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="b-phone">Teléfono</Label>
            <Input
              id="b-phone"
              type="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="b-address">Dirección</Label>
            <Input
              id="b-address"
              value={form.address}
              onChange={(e) =>
                setForm({ ...form, address: e.target.value })
              }
            />
          </div>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Colores de tu página</legend>
          <p id="b-colors-hint" className="text-sm text-muted-foreground">
            Se usan en tu página pública de reservas.
          </p>
          <div className="grid gap-4 pt-1 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="b-primary">Color principal</Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Elegir color principal"
                  value={form.primary_color}
                  onChange={(e) =>
                    setForm({ ...form, primary_color: e.target.value })
                  }
                  className="h-10 w-12 shrink-0 cursor-pointer border border-input bg-card p-1"
                />
                <Input
                  id="b-primary"
                  value={form.primary_color}
                  aria-describedby="b-colors-hint"
                  onChange={(e) =>
                    setForm({ ...form, primary_color: e.target.value })
                  }
                  className="flex-1 font-mono"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="b-secondary">Color secundario</Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Elegir color secundario"
                  value={form.secondary_color}
                  onChange={(e) =>
                    setForm({ ...form, secondary_color: e.target.value })
                  }
                  className="h-10 w-12 shrink-0 cursor-pointer border border-input bg-card p-1"
                />
                <Input
                  id="b-secondary"
                  value={form.secondary_color}
                  aria-describedby="b-colors-hint"
                  onChange={(e) =>
                    setForm({ ...form, secondary_color: e.target.value })
                  }
                  className="flex-1 font-mono"
                />
              </div>
            </div>
          </div>
        </fieldset>
        <div className="space-y-2">
          <Label htmlFor="b-cancel">
            Horas mínimas para cancelar una cita
          </Label>
          <Input
            id="b-cancel"
            type="number"
            inputMode="numeric"
            min={0}
            value={form.cancellation_hours}
            aria-describedby="b-cancel-hint"
            onChange={(e) =>
              setForm({
                ...form,
                cancellation_hours: Number(e.target.value),
              })
            }
            className="w-32 tabular"
          />
          <p id="b-cancel-hint" className="text-sm text-muted-foreground">
            Los clientes solo podrán cancelar dentro de este período.
          </p>
        </div>
        <div className="border-t border-border pt-5">
          <Button onClick={handleSave} disabled={loading}>
            <Save className="h-4 w-4" />
            {loading ? "Guardando..." : "Guardar cambios"}
          </Button>
        </div>
      </SettingsSection>
    </>
  );
}
