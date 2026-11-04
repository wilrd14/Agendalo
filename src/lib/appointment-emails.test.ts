import { describe, expect, it } from "vitest";
import { buildBookingEmail, type BookingEmailData } from "./appointment-emails";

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
