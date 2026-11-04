"use client";

import { useState } from "react";
import Link from "next/link";
import { useSupabaseBrowser } from "@/lib/use-supabase-browser";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ProTag, SettingsSection } from "@/components/settings/settings-section";
import { toast } from "sonner";
import { Save } from "lucide-react";
import { DEFAULT_REMINDER_TEMPLATE, renderReminderTemplate } from "@/lib/twilio/send-message";
import type { BusinessPlan } from "@/lib/plans";

interface Props {
  businessId: string;
  plan: BusinessPlan;
  initialSmsEnabled: boolean;
  initialTemplate: string | null;
}

export default function CommunicationSettings({
  businessId,
  plan,
  initialSmsEnabled,
  initialTemplate,
}: Props) {
  const supabase = useSupabaseBrowser();
  const isPro = plan === "pro";

  const [smsEnabled, setSmsEnabled] = useState(initialSmsEnabled);
  const [template, setTemplate] = useState(initialTemplate ?? DEFAULT_REMINDER_TEMPLATE);
  const [loading, setLoading] = useState(false);

  const preview = renderReminderTemplate(template, {
    clientName: "María",
    businessName: "Tu Negocio",
    serviceName: "Corte de cabello",
    date: "jueves, 12 de septiembre",
    startTime: "3:00 PM",
  });

  const handleSave = async () => {
    setLoading(true);
    try {
      const { error } = await supabase
        .from("businesses")
        .update({
          sms_reminders_enabled: smsEnabled,
          reminder_message_template: template,
        })
        .eq("id", businessId);

      if (error) throw error;
      toast.success("Preferencias de comunicación guardadas");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Error al guardar";
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const variables = ["{{cliente}}", "{{negocio}}", "{{servicio}}", "{{fecha}}", "{{hora}}"];

  return (
    <SettingsSection
      id="communication"
      title="Recordatorios por SMS"
      description="Además del email, avisa a tus clientes 24 h antes de su cita por mensaje de texto."
      aside={!isPro ? <ProTag /> : undefined}
    >
      {!isPro && (
        <p className="text-sm text-muted-foreground">
          Los recordatorios por SMS son una función del plan Pro.{" "}
          <Link href="/billing" className="font-semibold text-foreground underline">
            Ver plan Pro
          </Link>
        </p>
      )}

      <div className={`space-y-5 ${!isPro ? "opacity-60" : ""}`} aria-disabled={!isPro || undefined}>
        <div className="flex items-center justify-between gap-4">
          <div>
            <Label htmlFor="sms-toggle">Recordatorio por SMS</Label>
            <p id="sms-toggle-hint" className="mt-1 text-sm text-muted-foreground">
              Se envía al número del cliente registrado en la cita.
            </p>
          </div>
          <Switch
            id="sms-toggle"
            aria-describedby="sms-toggle-hint"
            checked={smsEnabled}
            onCheckedChange={setSmsEnabled}
            disabled={!isPro}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="msg-template">Mensaje personalizado</Label>
          <Textarea
            id="msg-template"
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
            rows={3}
            disabled={!isPro}
            placeholder={DEFAULT_REMINDER_TEMPLATE}
            aria-describedby="msg-template-vars"
          />
          <p id="msg-template-vars" className="text-sm text-muted-foreground">
            Variables disponibles:{" "}
            {variables.map((v, idx) => (
              <span key={v}>
                <code className="bg-tone-1 px-1 font-mono text-xs text-foreground">{v}</code>
                {idx < variables.length - 1 ? " " : ""}
              </span>
            ))}
          </p>
        </div>

        <figure className="border-l-2 border-foreground bg-tone-1 px-3 py-2.5">
          <figcaption className="mb-1 text-xs text-muted-foreground">Vista previa</figcaption>
          <p className="text-sm text-foreground">{preview}</p>
        </figure>

        <div className="border-t border-border pt-5">
          <Button onClick={handleSave} disabled={loading || !isPro}>
            <Save className="h-4 w-4" />
            {loading ? "Guardando..." : "Guardar preferencias"}
          </Button>
        </div>
      </div>
    </SettingsSection>
  );
}
