"use client";

import { useState } from "react";
import { useSupabaseBrowser } from "@/lib/use-supabase-browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatMoney } from "@/lib/money";
import { toast } from "sonner";
import { Pencil, Trash2, Plus, Eye, EyeOff } from "lucide-react";
import ImageUpload from "@/components/ui/image-upload";

interface Service {
  id: string;
  name: string;
  description: string | null;
  duration_minutes: number;
  price: number;
  currency: string;
  is_active: boolean;
  image_url: string | null;
}

interface ServiceForm {
  name: string;
  description: string;
  duration_minutes: number;
  price: number;
  image_url: string | null;
}

const initialForm: ServiceForm = {
  name: "",
  description: "",
  duration_minutes: 30,
  price: 0,
  image_url: null,
};

export default function ServicesManager({
  businessId,
  businessCurrency,
  initialServices,
}: {
  businessId: string;
  businessCurrency: string;
  initialServices: Service[];
}) {
  const supabase = useSupabaseBrowser();
  const [services, setServices] = useState<Service[]>(initialServices);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Service | null>(null);
  const [form, setForm] = useState<ServiceForm>(initialForm);
  const [loading, setLoading] = useState(false);

  const openCreate = () => {
    setEditing(null);
    setForm(initialForm);
    setOpen(true);
  };

  const openEdit = (service: Service) => {
    setEditing(service);
    setForm({
      name: service.name,
      description: service.description ?? "",
      duration_minutes: service.duration_minutes,
      price: Number(service.price),
      image_url: service.image_url,
    });
    setOpen(true);
  };

  const handleSubmit = async () => {
    setLoading(true);
    try {
      if (editing) {
        const { error } = await supabase
          .from("services")
          .update({
            name: form.name,
            description: form.description || null,
            duration_minutes: form.duration_minutes,
            price: form.price,
            image_url: form.image_url,
          })
          .eq("id", editing.id);

        if (error) throw error;
        setServices((prev) =>
          prev.map((s) =>
            s.id === editing.id
              ? {
                  ...s,
                  name: form.name,
                  description: form.description || null,
                  duration_minutes: form.duration_minutes,
                  price: form.price,
                  image_url: form.image_url,
                }
              : s
          )
        );
        toast.success("Servicio actualizado");
      } else {
        const { data, error } = await supabase
          .from("services")
          .insert({
            business_id: businessId,
            name: form.name,
            description: form.description || null,
            duration_minutes: form.duration_minutes,
            price: form.price,
            currency: businessCurrency,
            image_url: form.image_url,
          })
          .select()
          .single();

        if (error) throw error;
        setServices((prev) => [...prev, data]);
        toast.success("Servicio creado");
      }
      setOpen(false);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al guardar servicio";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (service: Service) => {
    const confirmed = window.confirm(
      `¿Eliminar el servicio "${service.name}"?`
    );
    if (!confirmed) return;

    try {
      const { error } = await supabase
        .from("services")
        .delete()
        .eq("id", service.id);

      if (error) throw error;
      setServices((prev) => prev.filter((s) => s.id !== service.id));
      toast.success("Servicio eliminado");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al eliminar servicio";
      toast.error(message);
    }
  };

  const handleToggleActive = async (service: Service) => {
    const next = !service.is_active;
    try {
      const { error } = await supabase
        .from("services")
        .update({ is_active: next })
        .eq("id", service.id);

      if (error) throw error;
      setServices((prev) =>
        prev.map((s) => (s.id === service.id ? { ...s, is_active: next } : s))
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error al actualizar servicio";
      toast.error(message);
    }
  };

  const visibleCount = services.filter((s) => s.is_active).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="text-sm text-muted-foreground tabular">
          {services.length === 0
            ? "Sin servicios todavía"
            : `${services.length} ${services.length === 1 ? "servicio" : "servicios"} · ${visibleCount} ${visibleCount === 1 ? "visible" : "visibles"} en tu página`}
        </p>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" /> Nuevo servicio
        </Button>
      </div>

      {services.length === 0 ? (
        <div className="border border-dashed border-input bg-card px-6 py-12 text-center">
          <p className="mx-auto max-w-[44ch] text-[15px] text-muted-foreground">
            Aún no tienes servicios. Crea el primero para que tus clientes
            puedan reservar.
          </p>
          <Button onClick={openCreate} variant="outline" className="mt-5">
            <Plus className="h-4 w-4" /> Crear servicio
          </Button>
        </div>
      ) : (
        <div className="bg-card">
          <div
            aria-hidden="true"
            className="hidden md:grid grid-cols-[minmax(0,1fr)_7rem_9rem_7.5rem] gap-4 border-b border-foreground px-4 py-2 text-xs text-muted-foreground"
          >
            <span>Servicio</span>
            <span className="text-right">Duración</span>
            <span className="text-right">Precio</span>
            <span className="text-right">Acciones</span>
          </div>
          <ul aria-label="Servicios">
            {services.map((service) => (
              <li
                key={service.id}
                className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-border px-4 py-3 last:border-b-0 md:grid-cols-[minmax(0,1fr)_7rem_9rem_7.5rem] ${
                  service.is_active ? "" : "bg-tone-1/60"
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  {service.image_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={service.image_url}
                      alt=""
                      className="hidden size-10 shrink-0 object-cover sm:block"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex min-w-0 items-center gap-2">
                      <h3
                        className={`truncate font-semibold ${
                          service.is_active ? "text-foreground" : "text-muted-foreground"
                        }`}
                      >
                        {service.name}
                      </h3>
                      {!service.is_active && (
                        <Badge variant="outline" className="flex-none border-input text-muted-foreground">
                          Oculto
                        </Badge>
                      )}
                    </div>
                    {service.description && (
                      <p className="line-clamp-1 text-sm text-muted-foreground">
                        {service.description}
                      </p>
                    )}
                  </div>
                </div>

                {/* Móvil: precio y duración a la derecha del nombre */}
                <div className="text-right tabular md:hidden">
                  <div className="font-semibold">
                    {formatMoney(service.price, service.currency)}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {service.duration_minutes} min
                  </div>
                </div>

                <div className="hidden text-right text-sm text-muted-foreground tabular md:block">
                  {service.duration_minutes} min
                </div>
                <div className="hidden text-right font-semibold tabular md:block">
                  {formatMoney(service.price, service.currency)}
                </div>

                <div className="col-span-2 -mr-2 flex items-center justify-end gap-0.5 md:col-span-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    title={service.is_active ? "Ocultar" : "Mostrar"}
                    aria-label={`${service.is_active ? "Ocultar" : "Mostrar"} ${service.name}`}
                    onClick={() => handleToggleActive(service)}
                  >
                    {service.is_active ? (
                      <Eye className="h-4 w-4" />
                    ) : (
                      <EyeOff className="h-4 w-4" />
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Editar"
                    aria-label={`Editar ${service.name}`}
                    onClick={() => openEdit(service)}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Eliminar"
                    aria-label={`Eliminar ${service.name}`}
                    onClick={() => handleDelete(service)}
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-3xl">
              {editing ? "Editar servicio" : "Nuevo servicio"}
            </DialogTitle>
            <DialogDescription>
              Completa la información del servicio.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <ImageUpload
              businessId={businessId}
              value={form.image_url}
              label="Imagen del servicio"
              onChange={(url) => setForm({ ...form, image_url: url })}
            />
            <div className="space-y-2">
              <Label htmlFor="svc-name">Nombre *</Label>
              <Input
                id="svc-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Ej: Corte de cabello"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="svc-desc">Descripción</Label>
              <Textarea
                id="svc-desc"
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                placeholder="Describe el servicio"
                aria-describedby="svc-desc-hint"
                rows={2}
              />
              <p id="svc-desc-hint" className="text-sm text-muted-foreground">
                Aparece debajo del nombre en tu página de reservas.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="svc-duration">Duración (min) *</Label>
                <Input
                  id="svc-duration"
                  type="number"
                  inputMode="numeric"
                  min={5}
                  step={5}
                  className="tabular"
                  value={form.duration_minutes}
                  aria-describedby="svc-duration-hint"
                  aria-invalid={form.duration_minutes < 5 ? true : undefined}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      duration_minutes: Number(e.target.value),
                    })
                  }
                />
                <p id="svc-duration-hint" className="text-sm text-muted-foreground">
                  Mínimo 5 minutos.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="svc-price">Precio ({businessCurrency}) *</Label>
                <Input
                  id="svc-price"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={0.01}
                  className="tabular"
                  value={form.price}
                  aria-invalid={form.price < 0 ? true : undefined}
                  onChange={(e) =>
                    setForm({ ...form, price: Number(e.target.value) })
                  }
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={loading || !form.name || form.price < 0 || form.duration_minutes < 5}
            >
              {loading ? "Guardando..." : editing ? "Guardar cambios" : "Crear"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
