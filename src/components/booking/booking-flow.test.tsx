import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { toast } from "sonner";

const { assignMock } = vi.hoisted(() => ({ assignMock: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("service=svc-1"),
}));

import BookingFlow from "@/components/booking/booking-flow";

const business = {
  id: "biz-1",
  name: "Mi Negocio",
  primary_color: "#059669",
  currency: "DOP",
};

const service = {
  id: "svc-1",
  name: "Consulta de equipos",
  description: null,
  duration_minutes: 60,
  price: 1000,
  currency: "DOP",
};

function baseProps(overrides: Record<string, any> = {}) {
  return {
    business,
    services: [service],
    availability: [{ id: "a1", day_of_week: new Date().getDay(), start_time: "09:00", end_time: "12:00" }],
    employees: [],
    token: "tok-1",
    ...overrides,
  };
}

type FetchRoute = { ok?: boolean; status?: number; json: unknown };

/** fetch falso que responde según la URL (la disponibilidad se consulta siempre). */
function mockFetch(routes: Record<string, FetchRoute | FetchRoute[]> = {}) {
  const queues: Record<string, FetchRoute[]> = {};
  for (const [k, v] of Object.entries(routes)) queues[k] = Array.isArray(v) ? [...v] : [v];
  global.fetch = vi.fn(async (url: string) => {
    const key = Object.keys(queues).find((k) => url.startsWith(k));
    const queue = key ? queues[key] : undefined;
    const route =
      (queue && (queue.length > 1 ? queue.shift() : queue[0])) ??
      (url.startsWith("/api/availability") ? { json: { busy: [] } } : { json: {} });
    return {
      ok: route.ok ?? true,
      status: route.status ?? 200,
      json: async () => route.json,
    };
  }) as any;
}

function fetchCalls(prefix: string) {
  return (global.fetch as any).mock.calls.filter(([url]: [string]) => url.startsWith(prefix));
}

/** Elige el segundo día disponible: siempre futuro, así ninguna hora está "pasada". */
async function pickFutureDay() {
  const dateButtons = screen.getAllByRole("button", { name: /de /i });
  fireEvent.click(dateButtons[1]);
}

async function goToStep3(overrides: Record<string, any> = {}) {
  render(<BookingFlow {...baseProps(overrides)} />);
  await pickFutureDay();
  // Select a time
  const timeButton = await screen.findByRole("button", { name: /^09:00$/ });
  fireEvent.click(timeButton);
  // Continue to step 3
  fireEvent.click(screen.getByText("Continuar"));
  await screen.findByText("Tus datos de contacto");
}

beforeEach(() => {
  (toast.success as any).mockClear();
  (toast.error as any).mockClear();
  assignMock.mockClear();
  mockFetch();
  Object.defineProperty(window, "location", {
    value: { assign: assignMock, href: "http://localhost" },
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("BookingFlow - pago PayPal", () => {
  it("muestra el botón PayPal en step 3 si paypalEnabled es true", async () => {
    await goToStep3({ paypalEnabled: true, paypalConversionRate: 60 });

    const paypalButton = screen.getByText("Pagar ahora con PayPal (USD)");
    expect(paypalButton).toBeInTheDocument();
  });

  it("NO muestra el botón PayPal si paypalEnabled es false", async () => {
    await goToStep3({ paypalEnabled: false });

    expect(
      screen.queryByText("Pagar ahora con PayPal (USD)")
    ).not.toBeInTheDocument();
  });

  it("al hacer clic en PayPal llama a /api/payments/paypal/create y redirige a approveUrl", async () => {
    mockFetch({
      "/api/payments/paypal/create": { json: { approveUrl: "https://paypal.com/approve" } },
    });

    await goToStep3({ paypalEnabled: true, paypalConversionRate: 60 });

    // Fill required client details
    fireEvent.change(screen.getByLabelText("Nombre completo"), { target: { value: "Cliente Test" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "cliente@example.com" } });

    fireEvent.click(screen.getByText("Pagar ahora con PayPal (USD)"));

    await waitFor(() => {
      expect(fetchCalls("/api/payments/paypal/create")).toHaveLength(1);
    });
    const [url, opts] = fetchCalls("/api/payments/paypal/create")[0];
    expect(url).toBe("/api/payments/paypal/create");
    const body = JSON.parse(opts.body);
    expect(body.businessId).toBe("biz-1");
    expect(body.serviceId).toBe("svc-1");
    expect(body.price).toBe(1000);
    expect(body.currency).toBe("DOP");
    expect(body.conversionRate).toBe(60);
    expect(body.employeeId).toBeNull();
    expect(assignMock).toHaveBeenCalledWith(
      "https://paypal.com/approve"
    );
  });

  it("envía el empleado elegido a PayPal (pago completo y depósito)", async () => {
    for (const [route, extra, label] of [
      ["/api/payments/paypal/create", {}, "Pagar ahora con PayPal (USD)"],
      [
        "/api/payments/paypal/create-deposit",
        { depositRequired: true, depositType: "percentage", depositPercentage: 20 },
        "Pagar depósito con PayPal (USD)",
      ],
    ] as const) {
      mockFetch({ [route]: { json: { approveUrl: "https://paypal.com/approve" } } });
      const { unmount } = render(
        <BookingFlow
          {...baseProps({
            paypalEnabled: true,
            paypalConversionRate: 60,
            employees: [{ id: "emp-1", name: "Ana" }],
            ...extra,
          })}
        />
      );
      fireEvent.click(screen.getByRole("button", { name: "Ana" }));
      await pickFutureDay();
      fireEvent.click(await screen.findByRole("button", { name: /^09:00$/ }));
      fireEvent.click(screen.getByText("Continuar"));
      await screen.findByText("Tus datos de contacto");
      await fillContact();
      fireEvent.click(screen.getByText(label));
      await waitFor(() => expect(fetchCalls(route)).toHaveLength(1));
      const body = JSON.parse(fetchCalls(route)[0][1].body);
      expect(body.employeeId).toBe("emp-1");
      unmount();
    }
  });

  it("deshabilita el botón PayPal si falta el email o el nombre", async () => {
    await goToStep3({ paypalEnabled: true, paypalConversionRate: 60 });

    // Sin email ni nombre: botón deshabilitado
    expect(
      screen.getByText("Pagar ahora con PayPal (USD)")
    ).toBeDisabled();
  });
});

describe("BookingFlow - elegir PayPal o transferencia", () => {
  const transferMethod = {
    bank_name: "Banco Popular",
    account_holder: "Barbería Los Primos",
    account_number: "123-456789-0",
    transfer_notes: null,
  };
  const created = {
    "/api/appointments/create": {
      status: 201,
      json: { id: "appt-1", cancelToken: "c", startTime: "09:00", endTime: "10:00" },
    },
  };

  it("con ambos activos ofrece las dos opciones y PayPal muestra solo su botón", async () => {
    await goToStep3({ paypalEnabled: true, paypalConversionRate: 60, transferMethod });

    expect(screen.getByRole("radio", { name: /PayPal/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Transferencia bancaria/ })).not.toBeChecked();
    expect(screen.getByText("Pagar ahora con PayPal (USD)")).toBeInTheDocument();
    expect(screen.queryByText("Confirmar reserva")).not.toBeInTheDocument();
  });

  it("eligiendo transferencia reserva y muestra la cuenta con el monto del servicio", async () => {
    mockFetch(created);
    await goToStep3({ paypalEnabled: true, paypalConversionRate: 60, transferMethod });
    await fillContact();

    fireEvent.click(screen.getByRole("radio", { name: /Transferencia bancaria/ }));
    expect(screen.queryByText("Pagar ahora con PayPal (USD)")).not.toBeInTheDocument();
    expect(screen.queryByText("Si pagas con PayPal")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Reservar y pagar por transferencia"));

    expect(await screen.findByText("Paga por transferencia")).toBeInTheDocument();
    expect(fetchCalls("/api/appointments/create")).toHaveLength(1);
    expect(fetchCalls("/api/payments/paypal")).toHaveLength(0);
    expect(screen.getByText("123-456789-0")).toBeInTheDocument();
    expect(screen.getByText("Monto").nextSibling).toHaveTextContent("RD$1,000");
  });

  it("tras reservar por transferencia deja subir el comprobante con el token de la cita", async () => {
    mockFetch({
      ...created,
      "/api/appointments/receipt": { status: 201, json: { ok: true, status: "submitted" } },
    });
    await goToStep3({ paypalEnabled: true, paypalConversionRate: 60, transferMethod });
    await fillContact();
    fireEvent.click(screen.getByRole("radio", { name: /Transferencia bancaria/ }));
    fireEvent.click(screen.getByText("Reservar y pagar por transferencia"));

    expect(await screen.findByText("Sube tu comprobante")).toBeInTheDocument();
    const enviar = screen.getByRole("button", { name: "Enviar comprobante" });
    expect(enviar).toBeDisabled();

    const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0])], "pago.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText(/Elegir foto o PDF/), { target: { files: [file] } });
    expect(screen.getByText("pago.jpg")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Enviar comprobante" }));

    expect(await screen.findByText("Comprobante enviado")).toBeInTheDocument();
    const [[, init]] = fetchCalls("/api/appointments/receipt");
    expect(init.method).toBe("POST");
    expect((init.body as FormData).get("token")).toBe("c");
  });

  it("no deja elegir un archivo de un tipo no permitido", async () => {
    mockFetch(created);
    await goToStep3({ paypalEnabled: true, paypalConversionRate: 60, transferMethod });
    await fillContact();
    fireEvent.click(screen.getByRole("radio", { name: /Transferencia bancaria/ }));
    fireEvent.click(screen.getByText("Reservar y pagar por transferencia"));

    await screen.findByText("Sube tu comprobante");
    const file = new File(["<svg/>"], "pago.svg", { type: "image/svg+xml" });
    fireEvent.change(screen.getByLabelText(/Elegir foto o PDF/), { target: { files: [file] } });
    expect(screen.getByRole("alert")).toHaveTextContent(/foto .* o un PDF/);
    expect(screen.getByRole("button", { name: "Enviar comprobante" })).toBeDisabled();
  });

  it("con depósito, transferir el depósito muestra solo el depósito a transferir", async () => {
    mockFetch(created);
    await goToStep3({
      paypalEnabled: true,
      paypalConversionRate: 60,
      transferMethod,
      depositRequired: true,
      depositType: "percentage",
      depositPercentage: 20,
    });
    await fillContact();

    fireEvent.click(screen.getByRole("radio", { name: /Transferencia bancaria/ }));
    expect(screen.getByText("Depósito por transferencia")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Reservar y transferir el depósito"));

    expect(await screen.findByText("Depósito a transferir")).toBeInTheDocument();
    expect(screen.getByText("Depósito a transferir").nextSibling).toHaveTextContent("RD$200");
    expect(fetchCalls("/api/payments/paypal")).toHaveLength(0);
  });

  it("sin transferencia activa no muestra la elección", async () => {
    await goToStep3({ paypalEnabled: true, paypalConversionRate: 60 });
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.getByText("Confirmar reserva")).toBeInTheDocument();
  });
});

async function fillContact() {
  fireEvent.change(screen.getByLabelText("Nombre completo"), { target: { value: "Cliente Test" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "cliente@example.com" } });
}

describe("BookingFlow - disponibilidad", () => {
  it("consulta /api/availability al elegir día y oculta las horas ocupadas", async () => {
    mockFetch({
      "/api/availability": { json: { busy: [{ start: "10:00", end: "11:00" }] } },
    });
    render(<BookingFlow {...baseProps()} />);
    await pickFutureDay();

    expect(await screen.findByRole("button", { name: /^09:00$/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^11:00$/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^10:00$/ })).not.toBeInTheDocument();

    const [url] = fetchCalls("/api/availability")[0];
    expect(url).toMatch(/businessId=biz-1/);
    expect(url).toMatch(/date=\d{4}-\d{2}-\d{2}/);
  });

  it("con un empleado elegido muestra horas aunque solo haya horario del negocio", async () => {
    render(
      <BookingFlow {...baseProps({ employees: [{ id: "emp-1", name: "Ana" }] })} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Ana" }));
    await pickFutureDay();
    expect(await screen.findByRole("button", { name: /^09:00$/ })).toBeInTheDocument();
  });

  it("«Quien esté disponible» ofrece las horas en que trabaja algún empleado", async () => {
    const day = new Date().getDay();
    render(
      <BookingFlow
        {...baseProps({
          employees: [{ id: "emp-1", name: "Ana" }],
          availability: [
            { id: "a1", day_of_week: day, start_time: "09:00", end_time: "10:00", employee_id: null },
            { id: "a2", day_of_week: day, start_time: "15:00", end_time: "16:00", employee_id: "emp-1" },
          ],
        })}
      />
    );
    await pickFutureDay();
    // Ana es la única y tiene horario propio: el del negocio no aplica.
    expect(await screen.findByRole("button", { name: /^15:00$/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^09:00$/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ana" }));
    expect(await screen.findByRole("button", { name: /^15:00$/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^09:00$/ })).not.toBeInTheDocument();
  });

  it("la cita de un empleado solo le quita esa hora a él", async () => {
    mockFetch({
      "/api/availability": {
        json: { busy: [{ start: "09:00", end: "10:00", employee_id: "emp-1" }] },
      },
    });
    render(
      <BookingFlow
        {...baseProps({
          employees: [
            { id: "emp-1", name: "Ana" },
            { id: "emp-2", name: "Luis" },
          ],
        })}
      />
    );
    await pickFutureDay();
    // Con «Quien esté disponible», Luis sigue libre a las 09:00.
    expect(await screen.findByRole("button", { name: /^09:00$/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ana" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /^09:00$/ })).not.toBeInTheDocument()
    );
    expect(screen.getByRole("button", { name: /^10:00$/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Luis" }));
    expect(await screen.findByRole("button", { name: /^09:00$/ })).toBeInTheDocument();
  });
});

describe("BookingFlow - reserva sin pago online", () => {
  it("prerrellena nombre, email y teléfono del cliente con sesión", async () => {
    await goToStep3({
      defaultClient: { name: "Ana Pérez", email: "ana@example.com", phone: "809-555-0101" },
    });
    expect(screen.getByLabelText("Nombre completo")).toHaveValue("Ana Pérez");
    expect(screen.getByLabelText("Email")).toHaveValue("ana@example.com");
    expect(screen.getByLabelText(/Teléfono/)).toHaveValue("809-555-0101");
  });

  it("reserva con POST /api/appointments/create sin mandar correos desde el navegador", async () => {
    mockFetch({
      "/api/appointments/create": {
        status: 201,
        json: { id: "appt-1", cancelToken: "tok-cancel", startTime: "09:00", endTime: "10:00" },
      },
    });
    await goToStep3();
    await fillContact();
    fireEvent.click(screen.getByText("Confirmar reserva"));

    expect(await screen.findByText("Tu cita está reservada")).toBeInTheDocument();
    const [, opts] = fetchCalls("/api/appointments/create")[0];
    const body = JSON.parse(opts.body);
    expect(body).toMatchObject({
      businessId: "biz-1",
      serviceId: "svc-1",
      employeeId: null,
      startTime: "09:00",
      clientName: "Cliente Test",
      clientEmail: "cliente@example.com",
    });
    expect(body.endTime).toBeUndefined();

    // El correo lo envía el servidor (C-4): el navegador no llama a /api/emails.
    expect(fetchCalls("/api/emails")).toHaveLength(0);
    expect(toast.success).toHaveBeenCalled();
  });

  it("muestra el error de la ruta en la página y en un toast", async () => {
    mockFetch({
      "/api/appointments/create": {
        ok: false,
        status: 400,
        json: { error: "Esa hora ya pasó, elige otra." },
      },
    });
    await goToStep3();
    await fillContact();
    fireEvent.click(screen.getByText("Confirmar reserva"));

    expect(await screen.findByRole("alert")).toHaveTextContent("Esa hora ya pasó, elige otra.");
    expect(toast.error).toHaveBeenCalledWith("Esa hora ya pasó, elige otra.");
    expect(screen.getByText("Tus datos de contacto")).toBeInTheDocument();
  });

  it("con 409 vuelve al paso de hora y refresca la disponibilidad", async () => {
    mockFetch({
      "/api/availability": [
        { json: { busy: [] } },
        { json: { busy: [{ start: "09:00", end: "10:00" }] } },
      ],
      "/api/appointments/create": {
        ok: false,
        status: 409,
        json: { error: "Ese horario ya no está disponible, elige otro." },
      },
    });
    await goToStep3();
    await fillContact();
    fireEvent.click(screen.getByText("Confirmar reserva"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Ese horario ya no está disponible, elige otro."
    );
    expect(screen.queryByText("Tus datos de contacto")).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /^10:00$/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^09:00$/ })).not.toBeInTheDocument();
    expect(fetchCalls("/api/availability")).toHaveLength(2);
    expect(toast.error).toHaveBeenCalled();
  });
});
