import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildBookingEmail, sendBookingEmail, sendCancellationEmail, type BookingEmailData } from "./appointment-emails";

const { mockSendEmail } = vi.hoisted(() => ({ mockSendEmail: vi.fn() }));
vi.mock("@/lib/resend/send-email", () => ({ sendEmail: mockSendEmail }));

const base: BookingEmailData = {
  clientName: "Ana",
  serviceName: "Tinte",
  servicePrice: 800,
  currency: "DOP",
  businessName: "Salón Rosa",
  businessPhone: "809-555-0101",
  date: "2026-11-09",
  startTime: "11:00:00",
  endTime: "12:30:00",
  cancelUrl: "https://agendalo.test/cancelar/tok",
  transfer: null,
};

/** Texto visible del HTML, para comprobar el mensaje sin depender del marcado. */
function text(html: string) {
  return html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
}

describe("buildBookingEmail", () => {
  it("transferencia pendiente: no dice confirmada y trae datos bancarios y monto", () => {
    const { subject, html } = buildBookingEmail(
      {
        ...base,
        transfer: {
          bank_name: "Banco Popular",
          account_holder: "Salón Rosa SRL",
          account_number: "123-456",
          transfer_notes: "Envía el comprobante por WhatsApp",
        },
      },
      { kind: "pending" }
    );
    const t = text(html);
    expect(subject).toBe("Recibimos tu reserva en Salón Rosa");
    expect(t).toMatch(/Recibimos tu reserva/);
    expect(t).not.toMatch(/confirmada/i);
    expect(t).toMatch(/Pendiente de pago/);
    expect(t).toMatch(/RD\$800/);
    expect(t).toMatch(/Banco Popular/);
    expect(t).toMatch(/123-456/);
    expect(t).toMatch(/Envía el comprobante/);
  });

  it("pago completo: dice que está pagado en US$ y su equivalente en RD$", () => {
    const { html } = buildBookingEmail(base, {
      kind: "paid",
      usd: 8.33,
      local: 500,
      currency: "DOP",
    });
    const t = text(html);
    expect(t).toMatch(/Pago recibido/);
    expect(t).toMatch(/pagada/);
    expect(t).toMatch(/US\$8\.33/);
    expect(t).toMatch(/RD\$500/);
    expect(t).not.toMatch(/DOP/);
  });

  it("depósito: depósito pagado y el resto a pagar en el negocio", () => {
    const { html } = buildBookingEmail(base, {
      kind: "deposit",
      usd: 2.67,
      local: 160,
      currency: "DOP",
    });
    const t = text(html);
    expect(t).toMatch(/Depósito pagado/);
    expect(t).toMatch(/US\$2\.67 \(RD\$160\)/);
    expect(t).toMatch(/Resto a pagar en el negocio RD\$640/);
  });

  it("horas sin segundos y enlace de cancelar", () => {
    const { html } = buildBookingEmail(base, { kind: "pending" });
    expect(html).toContain(">11:00<");
    expect(html).not.toContain("11:00:00");
    expect(html).toContain('href="https://agendalo.test/cancelar/tok"');
  });

  it("escapa el contenido del negocio y del cliente", () => {
    const { html } = buildBookingEmail(
      { ...base, clientName: "<script>x</script>" },
      { kind: "pending" }
    );
    expect(html).not.toContain("<script>");
  });
});


describe("notification recipient scope", () => {
  function fakeSupabase(appointment: Record<string, unknown>) {
    const from = vi.fn((table: string) => {
      if (table !== "appointments" && table !== "business_payment_methods") {
        throw new Error("Unexpected access to " + table);
      }

      const query = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({
          data: table === "appointments" ? appointment : null,
          error: null,
        }),
      };
      return query;
    });

    return { from } as unknown as SupabaseClient;
  }

  const appointment = {
    business_id: "business-1",
    client_id: "legacy-profile-id",
    client_contact_name: "Persona de esta cita",
    client_contact_email: " booking@example.com ",
    users: { email: "global@example.com", full_name: "Perfil global" },
    date: "2026-12-03",
    start_time: "11:00:00",
    end_time: "12:00:00",
  };

  beforeEach(() => {
    mockSendEmail.mockReset().mockResolvedValue({ ok: true });
  });

  it("sends booking and cancellation email to the saved booking email only", async () => {
    const supabase = fakeSupabase(appointment);
    expect(await sendBookingEmail(supabase, "a1", { kind: "pending" })).toBe(true);
    expect(await sendCancellationEmail(supabase, "a1", "Reagenda con el negocio")).toBe(true);
    expect(mockSendEmail).toHaveBeenCalledTimes(2);
    for (const [email] of mockSendEmail.mock.calls) {
      expect(email.to).toBe("booking@example.com");
      expect(email.html).not.toContain("Perfil global");
    }
    expect(supabase.from).not.toHaveBeenCalledWith("users");
  });

  it("does not send a notification for a legacy row without a recipient snapshot", async () => {
    const supabase = fakeSupabase({ ...appointment, client_contact_name: null, client_contact_email: null });
    expect(await sendBookingEmail(supabase, "a1", { kind: "pending" })).toBe(false);
    expect(await sendCancellationEmail(supabase, "a1")).toBe(false);
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(supabase.from).not.toHaveBeenCalledWith("users");
  });
});
