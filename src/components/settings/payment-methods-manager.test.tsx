import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { toast } from "sonner";

const { mockUpsert } = vi.hoisted(() => ({ mockUpsert: vi.fn() }));

vi.mock("@/lib/use-supabase-browser", () => ({
  useSupabaseBrowser: () => ({
    from: () => ({
      upsert: mockUpsert,
    }),
  }),
}));

import PaymentMethodsManager from "@/components/settings/payment-methods-manager";

const businessId = "biz-1";

const defaultDeposit = {
  deposit_required: false,
  deposit_type: "percentage" as const,
  deposit_percentage: 20,
  deposit_fixed_amount: 0,
};

beforeEach(() => {
  mockUpsert.mockReset();
  (toast.success as any).mockClear();
  (toast.error as any).mockClear();
});

describe("PaymentMethodsManager", () => {
  it("renderiza los dos métodos de pago (PayPal y Transferencia)", () => {
    render(
      <PaymentMethodsManager
        businessId={businessId}
        businessCurrency="DOP"
        initialMethods={[]}
        plan="basic"
        initialDeposit={defaultDeposit}
      />
    );

    expect(screen.getByText("PayPal (online)")).toBeInTheDocument();
    expect(screen.getByText("Transferencia bancaria")).toBeInTheDocument();
    expect(screen.getByText("Métodos de pago")).toBeInTheDocument();
  });

  it("sin fila en la BD, PayPal arranca desactivado", () => {
    render(
      <PaymentMethodsManager
        businessId={businessId}
        businessCurrency="DOP"
        initialMethods={[]}
        plan="pro"
        initialDeposit={defaultDeposit}
      />
    );

    expect(screen.getByRole("switch", { name: "PayPal (online)" })).toHaveAttribute(
      "aria-checked",
      "false"
    );
    expect(screen.queryByText(/Conversión de moneda para PayPal/)).not.toBeInTheDocument();
  });

  it("muestra el panel de conversión de moneda al activar PayPal en Pro", () => {
    render(
      <PaymentMethodsManager
        businessId={businessId}
        businessCurrency="DOP"
        initialMethods={[]}
        plan="pro"
        initialDeposit={defaultDeposit}
      />
    );

    fireEvent.click(screen.getByRole("switch", { name: "PayPal (online)" }));
    expect(screen.getByText(/Conversión de moneda para PayPal/)).toBeInTheDocument();
    expect(screen.getByLabelText("Tasa (DOP por USD)")).toBeInTheDocument();
  });

  it("en Basic el interruptor de PayPal está bloqueado con «Plan Pro» y enlace a Facturación", () => {
    render(
      <PaymentMethodsManager
        businessId={businessId}
        businessCurrency="DOP"
        initialMethods={[]}
        plan="basic"
        initialDeposit={defaultDeposit}
      />
    );

    expect(screen.getByRole("switch", { name: "PayPal (online)" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Transferencia bancaria" })).not.toBeDisabled();
    expect(screen.getAllByText("Plan Pro").length).toBeGreaterThanOrEqual(2);
    for (const link of screen.getAllByRole("link", { name: "Ver en Facturación" })) {
      expect(link).toHaveAttribute("href", "/billing");
    }
    expect(screen.getByRole("switch", { name: "Requerir depósito" })).toHaveAttribute("aria-disabled", "true");
  });

  it("en prueba gratis (paypalAllowed) PayPal no está bloqueado", () => {
    render(
      <PaymentMethodsManager
        businessId={businessId}
        businessCurrency="DOP"
        initialMethods={[]}
        plan={null}
        paypalAllowed
        initialDeposit={defaultDeposit}
      />
    );

    expect(screen.getByRole("switch", { name: "PayPal (online)" })).not.toBeDisabled();
  });

  it("no deja activar PayPal sin el correo de la cuenta del negocio", async () => {
    render(
      <PaymentMethodsManager
        businessId={businessId}
        businessCurrency="DOP"
        initialMethods={[]}
        plan="pro"
        todayRate={{ rate: 61.17, date: "2026-12-02" }}
        initialDeposit={defaultDeposit}
      />
    );

    fireEvent.click(screen.getByRole("switch", { name: "PayPal (online)" }));
    fireEvent.change(screen.getByLabelText("Correo de PayPal"), { target: { value: "no-es-correo" } });
    fireEvent.click(screen.getByText("Guardar métodos de pago"));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalled();
    });
    expect(mockUpsert).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Correo de PayPal")).toHaveAttribute("aria-invalid", "true");
  });

  it("no deja activar PayPal sin una tasa mayor que 0", async () => {
    render(
      <PaymentMethodsManager
        businessId={businessId}
        businessCurrency="DOP"
        initialMethods={[]}
        plan="pro"
        initialDeposit={defaultDeposit}
      />
    );

    fireEvent.click(screen.getByRole("switch", { name: "PayPal (online)" }));
    fireEvent.change(screen.getByLabelText("Correo de PayPal"), { target: { value: "dueno@barberia.do" } });
    fireEvent.click(screen.getByText("Guardar métodos de pago"));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalled();
    });
    expect(mockUpsert).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Tasa (DOP por USD)")).toHaveAttribute("aria-invalid", "true");
  });

  it("con la tasa del Banco Central del día, PayPal se guarda sin tasa propia", async () => {
    mockUpsert.mockResolvedValue({ error: null });
    render(
      <PaymentMethodsManager
        businessId={businessId}
        businessCurrency="DOP"
        initialMethods={[]}
        plan="pro"
        todayRate={{ rate: 61.17, date: "2026-12-02" }}
        initialDeposit={defaultDeposit}
      />
    );

    fireEvent.click(screen.getByRole("switch", { name: "PayPal (online)" }));
    fireEvent.change(screen.getByLabelText("Correo de PayPal"), { target: { value: "dueno@barberia.do" } });
    expect(screen.getByText(/RD\$61\.17 por US\$1/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Divisa" })).toHaveAttribute("href", "https://divisa.do");
    fireEvent.click(screen.getByText("Guardar métodos de pago"));

    await waitFor(() => {
      expect(mockUpsert).toHaveBeenCalled();
    });
    const paypalRow = mockUpsert.mock.calls.find((c) => c[0]!.type === "paypal");
    expect(paypalRow?.[0]!.is_enabled).toBe(true);
    expect(paypalRow?.[0]!.paypal_conversion_rate).toBeNull();
  });

  it("refresca sola la tasa del placeholder desde el servidor", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ rate: 62.05, date: "2026-12-03" }), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      render(
        <PaymentMethodsManager
          businessId={businessId}
          businessCurrency="DOP"
          initialMethods={[]}
          plan="pro"
          todayRate={{ rate: 61.17, date: "2026-12-02" }}
          initialDeposit={defaultDeposit}
        />
      );
      fireEvent.click(screen.getByRole("switch", { name: "PayPal (online)" }));

      await waitFor(() => {
        expect(screen.getByLabelText("Tasa (DOP por USD)")).toHaveAttribute("placeholder", "Automática: 62.05");
      });
      expect(fetchMock).toHaveBeenCalledWith("/api/rates/usd", { cache: "no-store" });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("en Basic guarda PayPal desactivado aunque la fila lo tuviera activo", async () => {
    mockUpsert.mockResolvedValue({ error: null });
    render(
      <PaymentMethodsManager
        businessId={businessId}
        businessCurrency="DOP"
        initialMethods={[
          {
            id: "pm-1",
            business_id: businessId,
            type: "paypal",
            is_enabled: true,
            bank_name: null,
            account_holder: null,
            account_number: null,
            transfer_notes: null,
            paypal_conversion_rate: null,
            paypal_email: null,
          },
        ]}
        plan="basic"
        initialDeposit={defaultDeposit}
      />
    );

    fireEvent.click(screen.getByText("Guardar métodos de pago"));

    await waitFor(() => {
      expect(mockUpsert).toHaveBeenCalledTimes(2);
    });
    const paypalRow = mockUpsert.mock.calls.find((c) => c[0]!.type === "paypal");
    expect(paypalRow?.[0]!.is_enabled).toBe(false);
  });

  it("guarda los métodos llamando a upsert para cada tipo", async () => {
    mockUpsert.mockResolvedValue({ error: null });

    render(
      <PaymentMethodsManager
        businessId={businessId}
        businessCurrency="DOP"
        initialMethods={[]}
        plan="basic"
        initialDeposit={defaultDeposit}
      />
    );

    fireEvent.click(screen.getByText("Guardar métodos de pago"));

    await waitFor(() => {
      expect(mockUpsert).toHaveBeenCalledTimes(2);
    });
    expect(toast.success).toHaveBeenCalledWith("Métodos de pago guardados");
  });

  it("muestra error de toast si upsert falla", async () => {
    mockUpsert.mockResolvedValue({ error: new Error("RLS bloqueado") });

    render(
      <PaymentMethodsManager
        businessId={businessId}
        businessCurrency="DOP"
        initialMethods={[]}
        plan="basic"
        initialDeposit={defaultDeposit}
      />
    );

    fireEvent.click(screen.getByText("Guardar métodos de pago"));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalled();
    });
  });

  it("guarda la tasa de conversión ingresada", async () => {
    mockUpsert.mockResolvedValue({ error: null });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200 })
    );

    render(
      <PaymentMethodsManager
        businessId={businessId}
        businessCurrency="DOP"
        initialMethods={[]}
        plan="pro"
        initialDeposit={defaultDeposit}
      />
    );

    fireEvent.click(screen.getByRole("switch", { name: "PayPal (online)" }));
    fireEvent.change(screen.getByLabelText("Correo de PayPal"), { target: { value: "dueno@barberia.do" } });
    const rateInput = screen.getByLabelText("Tasa (DOP por USD)");
    fireEvent.change(rateInput, { target: { value: "60" } });
    fireEvent.click(screen.getByText("Guardar métodos de pago"));

    await waitFor(() => {
      expect(mockUpsert).toHaveBeenCalled();
    });
    const calls = mockUpsert.mock.calls;
    const paypalInsert = calls.find((c) => c[0]!.type === "paypal");
    expect(paypalInsert?.[0]!.paypal_conversion_rate).toBe(60);
    expect(paypalInsert?.[0]!.paypal_email).toBe("dueno@barberia.do");
    expect(paypalInsert?.[0]!.is_enabled).toBe(true);
  });
});
