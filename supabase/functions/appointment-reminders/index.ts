import { createClient } from "jsr:@supabase/supabase-js@2";
import { Resend } from "npm:resend@3";
import { sendTrialReminders } from "./trial-reminders.ts";
import { escapeReminderHtml, reminderContact } from "./booking-contact.ts";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

const DEFAULT_REMINDER_TEMPLATE =
  "Hola {{cliente}}, te recordamos tu cita con {{negocio}} para {{servicio}} el {{fecha}} a las {{hora}}. ¡Te esperamos!";

function renderTemplate(
  template: string | null | undefined,
  data: { clientName: string; businessName: string; serviceName: string; date: string; startTime: string }
): string {
  const tpl = template && template.trim() ? template : DEFAULT_REMINDER_TEMPLATE;
  return tpl
    .replaceAll("{{cliente}}", data.clientName)
    .replaceAll("{{negocio}}", data.businessName)
    .replaceAll("{{servicio}}", data.serviceName)
    .replaceAll("{{fecha}}", data.date)
    .replaceAll("{{hora}}", data.startTime);
}

async function sendTwilioMessage(opts: {
  accountSid: string;
  apiKeySid: string;
  apiKeySecret: string;
  to: string;
  from: string;
  body: string;
}): Promise<{ ok: boolean; error?: string }> {
  const url = `https://api.twilio.com/2010-04-01/Accounts/${opts.accountSid}/Messages.json`;
  const form = new URLSearchParams({ To: opts.to, From: opts.from, Body: opts.body });
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${opts.apiKeySid}:${opts.apiKeySecret}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
    });
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data?.message ?? `Twilio ${res.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Error de red con Twilio" };
  }
}

function firstRelation<T>(value: T | T[] | null | undefined): T | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

function equalSecret(expected: string, supplied: string | null): boolean {
  if (!supplied || supplied.length !== expected.length || expected.length < 32) return false;
  let different = 0;
  for (let i = 0; i < expected.length; i++) {
    different |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
  }
  return different === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const resendApiKey = Deno.env.get("RESEND_API_KEY")!;
    const siteUrl = Deno.env.get("SITE_URL") ?? "https://agendalo.dev";
    const cronSecret = Deno.env.get("CRON_SECRET") ?? "";
    const emailFrom = Deno.env.get("EMAIL_FROM") ?? "Agendalo <notifications@wilrd14.dev>";

    // Credenciales de Twilio (opcionales: si faltan, simplemente se omite
    // el envío por SMS/WhatsApp y solo se manda el recordatorio por email).
    const twilioAccountSid = Deno.env.get("TWILIO_ACCOUNT_SID") ?? "";
    const twilioApiKeySid = Deno.env.get("TWILIO_API_KEY_SID") ?? "";
    const twilioApiKeySecret = Deno.env.get("TWILIO_API_KEY_SECRET") ?? "";
    const twilioSmsNumber = Deno.env.get("TWILIO_PHONE_NUMBER") ?? "";
    const twilioReady = Boolean(twilioAccountSid && twilioApiKeySid && twilioApiKeySecret);

    if (req.method !== "POST") {
      return new Response(null, { status: 405, headers: { Allow: "POST, OPTIONS" } });
    }
    const auth = req.headers.get("x-cron-secret");
    if (!equalSecret(cronSecret, auth)) {
      return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const resend = new Resend(resendApiKey);

    const now = new Date();
    const trialReminders = await sendTrialReminders(supabase, { from: emailFrom, siteUrl, apiKey: resendApiKey, now }).catch((error) => {
      console.error("trial_reminders_unavailable", error?.code ?? "unknown");
      return { sent: 0, failed: 1 };
    });
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const dateStr = tomorrow.toISOString().split("T")[0];

    const { data: appointments, error: fetchError } = await supabase
      .from("appointments")
      .select(
        "id, business_id, date, start_time, end_time, cancel_token, services(name), client_contact_name, client_contact_email, client_contact_phone, businesses(name, sms_reminders_enabled, reminder_message_template)"
      )
      .eq("date", dateStr)
      .eq("status", "confirmed");

    if (fetchError) {
      return errorResponse(`fetch: ${fetchError.message}`, corsHeaders);
    }

    // Plan vigente por negocio (para no enviar SMS/WhatsApp — funciones Pro —
    // a negocios en plan Basic, aunque tuvieran el toggle activado). Una
    // suscripción Pro cancelada sigue vigente hasta current_period_end
    // (misma regla que getActiveBusinessPlan en src/lib/plans.ts).
    const businessIds = Array.from(
      new Set((appointments ?? []).map((a) => a.business_id as string))
    );
    const proBusinessIds = new Set<string>();
    if (businessIds.length > 0) {
      const { data: subs } = await supabase
        .from("subscriptions")
        .select("business_id, plan, status, current_period_end")
        .in("business_id", businessIds)
        .in("status", ["active", "past_due", "cancelled"])
        .eq("plan", "pro");
      const nowMs = Date.now();
      (subs ?? [])
        .filter(
          (s) =>
            s.status !== "cancelled" ||
            (s.current_period_end != null &&
              new Date(s.current_period_end as string).getTime() > nowMs)
        )
        .forEach((s) => proBusinessIds.add(s.business_id as string));
    }

    let sentEmail = 0;
    let sentSms = 0;
    let skipped = 0;
    let failed = 0;
    const errors: string[] = [];

    for (const appt of appointments ?? []) {
      const client = reminderContact(appt);
      const service = firstRelation<{ name: string }>(appt.services);
      const business = firstRelation<{
        name: string;
        sms_reminders_enabled: boolean | null;
        reminder_message_template: string | null;
      }>(appt.businesses);

      const dt = new Date(`${appt.date as string}T00:00:00`);
      const dateLabel = dt.toLocaleDateString("es-DO", {
        weekday: "long",
        day: "numeric",
        month: "long",
      });
      const cancelUrl = appt.cancel_token
        ? `${siteUrl}/cancelar/${encodeURIComponent(appt.cancel_token)}`
        : "#";
      const isPro = proBusinessIds.has(appt.business_id as string);

      // --- Email (todos los planes) ---
      const { data: existingEmail } = await supabase
        .from("sent_reminders")
        .select("appointment_id")
        .eq("appointment_id", appt.id)
        .eq("channel", "email")
        .maybeSingle();

      if (!existingEmail && client.email) {
        const html = reminderEmailHtml({
          businessName: business?.name ?? "",
          clientName: client.name,
          serviceName: service?.name ?? "",
          date: dateLabel,
          startTime: String(appt.start_time).slice(0, 5),
          endTime: String(appt.end_time).slice(0, 5),
          cancelUrl,
        });

        const { error: emailError } = await resend.emails.send({
          from: emailFrom,
          to: client.email,
          subject: `Recordatorio: tu cita mañana con ${business?.name ?? "nosotros"}`,
          html,
        });

        if (emailError) {
          failed++;
          errors.push(`email ${appt.id}: provider error`);
        } else {
          await supabase
            .from("sent_reminders")
            .insert({ appointment_id: appt.id, channel: "email" });
          sentEmail++;
        }
      } else {
        skipped++;
      }

      // --- SMS (solo plan Pro + Twilio configurado + toggle activo) ---
      if (twilioReady && isPro && client.phone && business?.sms_reminders_enabled && twilioSmsNumber) {
        const messageBody = renderTemplate(business?.reminder_message_template, {
          clientName: client.name,
          businessName: business?.name ?? "",
          serviceName: service?.name ?? "",
          date: dateLabel,
          startTime: String(appt.start_time).slice(0, 5),
        });

        const { data: existingSms } = await supabase
          .from("sent_reminders")
          .select("appointment_id")
          .eq("appointment_id", appt.id)
          .eq("channel", "sms")
          .maybeSingle();

        if (!existingSms) {
          const result = await sendTwilioMessage({
            accountSid: twilioAccountSid,
            apiKeySid: twilioApiKeySid,
            apiKeySecret: twilioApiKeySecret,
            to: client.phone,
            from: twilioSmsNumber,
            body: messageBody,
          });
          if (result.ok) {
            await supabase
              .from("sent_reminders")
              .insert({ appointment_id: appt.id, channel: "sms" });
            sentSms++;
          } else {
            failed++;
            errors.push(`sms ${appt.id}: provider error`);
          }
        }
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        sentEmail,
        sentSms,
        skipped,
        failed,
        trialReminders,
        twilioReady,
        errors,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("CRON_ERR", err);
    const errorObj = err as { message?: string; name?: string };
    return errorResponse(
      `msg=${errorObj?.message ?? ""} name=${errorObj?.name ?? ""} str=${String(err)}`,
      corsHeaders
    );
  }
});

function errorResponse(msg: string, corsHeaders: Record<string, string>) {
  return new Response(JSON.stringify({ ok: false, error: msg }), {
    status: 500,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function reminderEmailHtml(data: {
  businessName: string;
  clientName: string;
  serviceName: string;
  date: string;
  startTime: string;
  endTime: string;
  cancelUrl: string;
}): string {
  return `
  <!DOCTYPE html>
  <html>
    <body style="margin:0;padding:0;background-color:#f9fafb;font-family:Inter,Helvetica,Arial,sans-serif;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f9fafb;padding:32px 16px;">
        <tr><td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;border-radius:12px;overflow:hidden;">
            <tr><td style="background-color:#059669;padding:24px 32px;text-align:center;"><h1 style="margin:0;color:#ffffff;font-size:20px;">Recordatorio de cita</h1></td></tr>
            <tr><td style="padding:32px;">
              <p style="margin:0 0 8px;color:#374151;">Hola <strong>${escapeReminderHtml(data.clientName)}</strong>,</p>
              <p style="margin:0 0 24px;color:#6b7280;">Te recordamos que tienes una cita mañana con <strong>${escapeReminderHtml(data.businessName)}</strong>.</p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f3f4f6;border-radius:8px;padding:16px;">
                <tr><td style="padding:8px 16px;color:#6b7280;font-size:14px;">Servicio</td><td style="padding:8px 16px;color:#111827;font-weight:600;">${escapeReminderHtml(data.serviceName)}</td></tr>
                <tr><td style="padding:8px 16px;color:#6b7280;font-size:14px;">Fecha</td><td style="padding:8px 16px;color:#111827;font-weight:600;">${escapeReminderHtml(data.date)}</td></tr>
                <tr><td style="padding:8px 16px;color:#6b7280;font-size:14px;">Hora</td><td style="padding:8px 16px;color:#111827;font-weight:600;">${escapeReminderHtml(data.startTime)} - ${escapeReminderHtml(data.endTime)}</td></tr>
              </table>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px;">
                <tr><td align="center" style="padding:8px;">
                  <a href="${escapeReminderHtml(data.cancelUrl)}" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:600;text-decoration:none;color:#ffffff;background-color:#dc2626;border-radius:6px;">Cancelar cita</a>
                </td></tr>
              </table>
            </td></tr>
          </table>
        </td></tr>
      </table>
    </body>
  </html>`;
}
