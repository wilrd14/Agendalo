import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { signature, lookup, finalize } = vi.hoisted(() => ({
  signature: vi.fn(), lookup: vi.fn(), finalize: vi.fn(),
}));
vi.mock("@/lib/paypal", () => ({ verifyPaypalWebhookSignature: signature }));
vi.mock("@/lib/service-payment", () => ({ finalizePaypalPayment: finalize }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: (table: string) => {
      expect(table).toBe("payment_sessions");
      return { select: () => ({ eq: (col: string, val: string) => {
        expect([col, val]).toEqual(["paypal_order_id", "ORDER-CHECKOUT"]);
        return { maybeSingle: lookup };
      } }) };
    },
  }),
}));

import { POST } from "./route";

function event(orderId: string | undefined = "ORDER-CHECKOUT") {
  return new NextRequest("https://agendalo.example/api/billing/webhook", {
    method: "POST",
    headers: {
      "paypal-transmission-id": "t",
      "paypal-transmission-time": "now",
      "paypal-cert-url": "https://api.sandbox.paypal.com/cert",
      "paypal-auth-algo": "SHA256withRSA",
      "paypal-transmission-sig": "sig",
    },
    body: JSON.stringify({
      event_type: "PAYMENT.CAPTURE.COMPLETED",
      resource: { id: "CAPTURE-CHECKOUT", supplementary_data: { related_ids: { order_id: orderId } } },
    }),
  });
}

beforeEach(() => {
  signature.mockReset().mockResolvedValue(true);
  lookup.mockReset().mockResolvedValue({ data: { id: "checkout-session" }, error: null });
  finalize.mockReset().mockResolvedValue({ success: true });
});

describe("PayPal checkout webhook", () => {
  it("ignora solicitudes sin firma válida antes de consultar la sesión", async () => {
    signature.mockResolvedValueOnce(false);
    expect((await POST(event())).status).toBe(400);
    expect(lookup).not.toHaveBeenCalled();
    expect(finalize).not.toHaveBeenCalled();
  });
  it("entrega la captura confirmada de la orden al conciliador", async () => {
    expect((await POST(event())).status).toBe(200);
    expect(finalize).toHaveBeenCalledWith("checkout-session", "ORDER-CHECKOUT", "CAPTURE-CHECKOUT");
  });
  it("pide un reintento si PayPal todavía no permite verificar el cobro", async () => {
    finalize.mockResolvedValueOnce({ success: false });
    expect((await POST(event())).status).toBe(503);
  });
  it("no reintenta una captura confirmada que requiere conciliación manual", async () => {
    finalize.mockResolvedValueOnce({ success: false, paidWithoutBooking: true });
    expect((await POST(event())).status).toBe(200);
  });
});
