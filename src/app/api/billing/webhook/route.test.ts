import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { signature, lookup, finalize, subscription, provider, renewal } = vi.hoisted(() => ({
  signature: vi.fn(), lookup: vi.fn(), finalize: vi.fn(),
  subscription: vi.fn(), provider: vi.fn(), renewal: vi.fn(),
}));
vi.mock("@/lib/paypal", () => ({ verifyPaypalWebhookSignature: signature, getPaypalSubscription: provider }));
vi.mock("@/lib/service-payment", () => ({ finalizePaypalPayment: finalize }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: (table: string) => {
      if (table === "subscriptions") {
        return {
          select: () => ({ eq: (column: string, id: string) => {
            expect([column, id]).toEqual(["paypal_subscription_id", "I-SANDBOX123"]);
            return { maybeSingle: subscription };
          } }),
          update: (values: object) => ({ eq: (key: string, id: string) => {
            expect([key, id]).toEqual(["id", "internal-subscription"]);
            return { eq: (providerColumn: string, providerId: string) => {
              expect([providerColumn, providerId]).toEqual(["paypal_subscription_id", "I-SANDBOX123"]);
              return { in: (statusColumn: string, statuses: string[]) => {
                expect([statusColumn, statuses]).toEqual(["status", ["active", "past_due"]]);
                return { lt: (periodColumn: string, end: string) => renewal(values, periodColumn, end) };
              } };
            } };
          } }),
        };
      }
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

const initialEnd = "2026-12-18T10:00:00.000Z";
const newPeriodEnd = "2027-01-18T10:00:00.000Z";
const sub = { id: "internal-subscription", status: "active", current_period_end: initialEnd, trial_ends_at: initialEnd };
const agreementId = "I-SANDBOX123";
const providerDetail = { status: "ACTIVE", billing_info: {
  next_billing_time: newPeriodEnd, last_payment: { amount: { value: "85.00" } },
} };

function sale(amount = "85.00", agreement: string | null = agreementId) {
  return new NextRequest("https://agendalo.example/api/billing/webhook", {
    method: "POST",
    headers: event().headers,
    body: JSON.stringify({ event_type: "PAYMENT.SALE.COMPLETED", resource: {
      id: "SALE-TRANSACTION", billing_agreement_id: agreement,
      amount: { total: amount, currency: "USD" },
    } }),
  });
}

describe("PayPal subscription renewal webhook", () => {
  beforeEach(() => {
    subscription.mockReset().mockResolvedValue({ data: sub, error: null });
    provider.mockReset().mockResolvedValue(providerDetail);
    renewal.mockReset().mockResolvedValue({ error: null });
  });

  it("reconciles the first positive subscription charge using the agreement and provider date", async () => {
    expect((await POST(sale())).status).toBe(200);
    expect(provider).toHaveBeenCalledWith(agreementId);
    expect(renewal).toHaveBeenCalledWith({ status: "active", current_period_end: newPeriodEnd }, "current_period_end", newPeriodEnd);
    expect(finalize).not.toHaveBeenCalled();
  });

  it("does not reapply an already reconciled period", async () => {
    subscription.mockResolvedValueOnce({ data: { ...sub, current_period_end: newPeriodEnd }, error: null });
    expect((await POST(sale())).status).toBe(200);
    expect(renewal).not.toHaveBeenCalled();
  });

  it("ignores a zero-value cycle and sales without a subscription identifier", async () => {
    expect((await POST(sale("0.00"))).status).toBe(200);
    subscription.mockClear();
    expect((await POST(sale("85.00", null))).status).toBe(200);
    expect(subscription).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
    expect(renewal).not.toHaveBeenCalled();
  });

  it("does not revive a cancelled subscription", async () => {
    subscription.mockResolvedValueOnce({ data: { ...sub, status: "cancelled" }, error: null });
    expect((await POST(sale())).status).toBe(200);
    expect(provider).not.toHaveBeenCalled();
    expect(renewal).not.toHaveBeenCalled();
  });

  it("asks PayPal to retry if billing details are not yet updated", async () => {
    provider.mockResolvedValueOnce({ ...providerDetail, billing_info: {
      next_billing_time: initialEnd, last_payment: { amount: { value: "0.00" } },
    } });
    expect((await POST(sale())).status).toBe(503);
    expect(renewal).not.toHaveBeenCalled();
  });
});
