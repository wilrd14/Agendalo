import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

const day = 24 * 60 * 60 * 1000;
export function trialReminderDays(endsAt: string, now: number): 1 | 3 | null {
  const remaining = Date.parse(endsAt) - now;
  if (remaining > 2*day && remaining <= 3*day) return 3;
  return remaining > 0 && remaining <= day ? 1 : null;
}

export async function sendTrialReminders(
  supabase: SupabaseClient,
  options: { from: string; siteUrl: string; apiKey: string; now: Date; fetcher?: typeof fetch }
) {
  const report = { sent: 0, failed: 0 };
  if (!options.apiKey) return report;
  const now = options.now.getTime();
  const { data, error } = await supabase.from("subscriptions")
    .select("id,plan,trial_ends_at,paddle_subscription_id,businesses!inner(owner_id)")
    .eq("signup_trial",true).eq("status","active")
    .gt("trial_ends_at", options.now.toISOString())
    .lte("trial_ends_at", new Date(now+3*day).toISOString());
  if (error) throw error;
  for (const row of data ?? []) {
    try {
      const days = trialReminderDays(row.trial_ends_at, now);
      if (!days) continue;
      const { data: sent, error: lookupError } = await supabase.from("trial_reminder_receipts")
        .select("subscription_id").eq("subscription_id",row.id).eq("days_before",days).maybeSingle();
      if (lookupError) throw lookupError;
      if (sent) continue;
      const business = Array.isArray(row.businesses) ? row.businesses[0] : row.businesses;
      if (!business?.owner_id) continue;
      const { data: { user }, error: ownerError } = await supabase.auth.admin.getUserById(business.owner_id);
      if (ownerError) throw ownerError;
      if (!user?.email || !user.email_confirmed_at) continue;
      const { data: stillActive, error: stateError } = await supabase.from("subscriptions")
        .select("id").eq("id",row.id).eq("status","active").eq("trial_ends_at",row.trial_ends_at).maybeSingle();
      if (stateError) throw stateError;
      if (!stillActive) continue;
      const date = new Intl.DateTimeFormat("es-DO", {
        dateStyle: "long", timeStyle: "short", timeZone: "America/Santo_Domingo",
      }).format(new Date(row.trial_ends_at));
      const dashboard = new URL("/billing", options.siteUrl).href;
      // Las pruebas de Paddle cobran los precios nuevos (más impuesto donde aplique);
      // las de PayPal, el precio de su plan de PayPal.
      const viaPaddle = Boolean(row.paddle_subscription_id);
      const price = viaPaddle
        ? (row.plan === "pro" ? "US$180" : "US$90")
        : (row.plan === "pro" ? "US$170" : "US$85");
      const charge = viaPaddle
        ? `Paddle tiene programado el primer cobro de ${price} al mes para esa fecha, más impuesto si aplica en tu país.`
        : `PayPal tiene programado el primer cobro de ${price} al mes para esa fecha.`;
      const response = await (options.fetcher ?? fetch)("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${options.apiKey}`, "Content-Type": "application/json",
          "Idempotency-Key": `agendalo-trial/${row.id}/${days}` },
        body: JSON.stringify({
          from: options.from, to: [user.email],
          subject: days === 1 ? "Tu prueba de Agendalo termina en 1 día" : "Tu prueba de Agendalo termina en 3 días",
          text: `Tu prueba gratuita termina el ${date} (hora de Santo Domingo). ${charge}\n\nSi no quieres continuar, cancela la renovación antes del primer cobro desde Facturación. Puedes conservar el acceso hasta el fin de la prueba sin pagar.\n\n${dashboard}`,
        }), signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) { report.failed++; continue; }
      const { error: saveError } = await supabase.from("trial_reminder_receipts")
        .insert({ subscription_id: row.id, days_before: days });
      if (saveError && saveError.code !== "23505") throw saveError;
      report.sent++;
    } catch {
      report.failed++;
    }
  }
  return report;
}
