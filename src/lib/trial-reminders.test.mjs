import { describe, expect, it, vi } from "vitest";
import { sendTrialReminders, trialReminderDays } from "../../supabase/functions/appointment-reminders/trial-reminders.ts";

const day = 86400000;
const end = "2026-12-18T10:00:00Z";
const endMs = Date.parse(end);
function database(extra = {}) {
  const sent = new Set();
  let active = true;
  return {
    setCancelled: () => { active = false; },
    auth: { admin: { getUserById: async () => ({ data: { user: { email: "owner@example.test", email_confirmed_at: "yes" } } }) } },
    from(table) {
      const filters = {};
      let selecting;
      const q = {
        select: (cols) => { selecting = cols; return q; },
        eq: (k, v) => { filters[k] = v; return q; },
        lte: () => q, gt: () => q,
        then: (cb) => cb({ data: active && selecting.includes("businesses") ? [{
          id: "checkout", plan: "pro", trial_ends_at: end, businesses: { owner_id: "owner" }, ...extra,
        }] : [] }),
        maybeSingle: async () => ({
          data: table === "trial_reminder_receipts"
            ? (sent.has(filters.days_before) ? { subscription_id: "checkout" } : null)
            : (active ? { id: "checkout" } : null),
        }),
        insert: async (row) => { sent.add(row.days_before); return { error: null }; },
      };
      return q;
    },
  };
}
describe("trial reminder worker", () => {
  it("sends one reminder per window and skips accounts that cancel", async () => {
    const api = vi.fn().mockResolvedValue({ ok: true });
    const db = database();
    const run = (remaining) => sendTrialReminders(db, {
      from: "agendalo@example.test", siteUrl: "https://agendalo.example", apiKey: "fixture",
      now: new Date(endMs - remaining * day), fetcher: api,
    });
    expect(await run(2.75)).toEqual({ sent: 1, failed: 0 });
    expect(await run(2.65)).toEqual({ sent: 0, failed: 0 });
    expect(await run(0.75)).toEqual({ sent: 1, failed: 0 });
    expect(api).toHaveBeenCalledTimes(2);
    const m = JSON.parse(api.mock.calls[0][1].body);
    expect(m.to).toEqual(["owner@example.test"]);
    expect(m.text).toContain("US$170");
    expect(m.text).toContain("https://agendalo.example/billing");
    db.setCancelled();
    expect(await run(0.25)).toEqual({ sent: 0, failed: 0 });
  });
  it("Paddle trials quote the new price and tax note", async () => {
    const api = vi.fn().mockResolvedValue({ ok: true });
    const db = database({ paddle_subscription_id: "sub_01" });
    await sendTrialReminders(db, {
      from: "agendalo@example.test", siteUrl: "https://agendalo.example", apiKey: "fixture",
      now: new Date(endMs - 2.75 * day), fetcher: api,
    });
    const m = JSON.parse(api.mock.calls[0][1].body);
    expect(m.text).toContain("Paddle tiene programado el primer cobro de US$180");
    expect(m.text).toContain("impuesto");
    expect(m.text).not.toContain("PayPal");
  });
  it("never schedules a reminder after the cutoff", () => {
    expect(trialReminderDays(end, endMs)).toBeNull();
    expect(trialReminderDays(end, endMs+1)).toBeNull();
  });
});
