import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { mapPaddleSubscription, verifyPaddleSignature } from "@/lib/paddle";

const secret = "pdl_ntfset_test";
const body = '{"event_type":"subscription.activated"}';
const now = 1_700_000_000_000;
const sign = (ts: number, b = body) =>
  `ts=${ts};h1=${createHmac("sha256", secret).update(`${ts}:${b}`).digest("hex")}`;

describe("verifyPaddleSignature", () => {
  const ts = now / 1000;
  it("acepta una firma válida", async () => {
    expect(await verifyPaddleSignature(body, sign(ts), secret, now)).toBe(true);
  });
  it("rechaza un cuerpo alterado", async () => {
    expect(await verifyPaddleSignature(body + " ", sign(ts), secret, now)).toBe(false);
  });
  it("rechaza una firma vieja", async () => {
    expect(await verifyPaddleSignature(body, sign(ts - 3600), secret, now)).toBe(false);
  });
  it("rechaza cabecera ausente o secreto equivocado", async () => {
    expect(await verifyPaddleSignature(body, null, secret, now)).toBe(false);
    expect(await verifyPaddleSignature(body, sign(ts), "otro", now)).toBe(false);
  });
});

describe("mapPaddleSubscription", () => {
  it("la prueba cuenta como activa y guarda el fin de la prueba", () => {
    const r = mapPaddleSubscription({
      id: "sub_1", status: "trialing", next_billed_at: "2026-12-25T00:00:00Z",
      items: [{ trial_dates: { ends_at: "2026-12-25T00:00:00Z" } }],
    });
    expect(r).toEqual({ status: "active", current_period_end: "2026-12-25T00:00:00Z", trial_ends_at: "2026-12-25T00:00:00Z" });
  });
  it("una cancelación programada conserva el acceso hasta la fecha", () => {
    const r = mapPaddleSubscription({
      id: "sub_1", status: "active",
      scheduled_change: { action: "cancel", effective_at: "2027-01-10T00:00:00Z" },
    });
    expect(r).toEqual({ status: "cancelled", current_period_end: "2027-01-10T00:00:00Z" });
  });
  it("past_due y canceled", () => {
    expect(mapPaddleSubscription({ id: "s", status: "past_due", next_billed_at: "2027-01-01T00:00:00Z" }).status).toBe("past_due");
    expect(mapPaddleSubscription({ id: "s", status: "canceled", canceled_at: "2027-01-02T00:00:00Z" }))
      .toEqual({ status: "cancelled", current_period_end: "2027-01-02T00:00:00Z" });
  });
});
