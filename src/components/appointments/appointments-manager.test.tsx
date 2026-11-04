import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { configure, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";

// Las acciones van a la ruta del panel (/api/panel/appointments/[id]).
const mockFetch = vi.fn();
const ok = (json: unknown) => ({ ok: true, status: 200, json: async () => json });
const fail = (error: string, status = 400) => ({ ok: false, status, json: async () => ({ error }) });
const lastCall = () => {
  const [url, init] = mockFetch.mock.calls[mockFetch.mock.calls.length - 1];
  return { url, body: JSON.parse(init.body) };
};

import AppointmentsManager from "@/components/appointments/appointments-manager";

type Status = "pending" | "confirmed" | "cancelled" | "completed";

function makeAppointment(
  id: string,
  overrides: Partial<{
    status: Status;
    date: string;
    start_time: string;
    clientName: string;
    clientEmail: string;
    phone: string | null;
    serviceName: string;
    price: number;
    currency: string;
    deposit_amount: number | null;
    deposit_status: "unpaid" | "paid" | "refunded" | null;
    cancellation_reason: string | null;
    payments: { amount: number; currency: string; status: string; is_deposit: boolean }[];
  }> = {}
) {
  const o = {
    status: "pending" as Status,
    date: "2026-03-10",
    start_time: "09:00",
    clientName: `Cliente ${id}`,
    clientEmail: `${id}@example.com`,
    phone: null,
    serviceName: "Corte",
    price: 500,
    currency: "DOP",
    deposit_amount: null,
    deposit_status: null,
    cancellation_reason: null,
    payments: [],
    ...overrides,
  };
  return {
    id,
    business_id: "biz-1",
    service_id: "svc-1",
    client_id: `client-${id}`,
    date: o.date,
    start_time: o.start_time,
    end_time: "10:00",
    status: o.status,
    notes: null,
    services: { id: "svc-1", name: o.serviceName, price: o.price, currency: o.currency },
    users: { id: `client-${id}`, full_name: o.clientName, email: o.clientEmail, phone: o.phone },
    deposit_amount: o.deposit_amount,
    deposit_status: o.deposit_status,
    cancellation_reason: o.cancellation_reason,
    payments: o.payments,
  };
}

const button = (name: RegExp) => screen.getByRole("button", { name });
const queryButton = (name: RegExp) => screen.queryByRole("button", { name });
const getSearchInput = () =>
  screen.queryByRole("searchbox") ?? screen.getByRole("textbox");

// Los componentes con diálogos/portales tardan en montarse la primera vez y,
// bajo carga (p. ej. con --coverage), el timeout por defecto de 5 s es justo.
vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 5000 });

beforeEach(() => {
  mockFetch.mockReset();
  vi.stubGlobal("fetch", mockFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("AppointmentsManager - listado, filtros y búsqueda", () => {
  const appointments = [
    makeAppointment("a1", { status: "pending", clientName: "Ana Pérez", serviceName: "Corte", date: "2026-03-12" }),
    makeAppointment("a2", { status: "confirmed", clientName: "Bruno Díaz", serviceName: "Barba", date: "2026-03-10" }),
    makeAppointment("a3", { status: "completed", clientName: "Carla Gómez", serviceName: "Tinte", date: "2026-03-11" }),
    makeAppointment("a4", { status: "cancelled", clientName: "Diego Ruiz", clientEmail: "diego@correo.do", serviceName: "Corte", date: "2026-03-09" }),
  ];

  it("muestra todas las citas ordenadas por fecha y hora", () => {
    render(<AppointmentsManager initialAppointments={appointments} />);

    const names = ["Diego Ruiz", "Bruno Díaz", "Carla Gómez", "Ana Pérez"];
    const nodes = names.map((n) => screen.getByText(n));
    for (let i = 0; i < nodes.length - 1; i++) {
      expect(
        nodes[i].compareDocumentPosition(nodes[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
  });

  it("ordena por hora cuando la fecha coincide", () => {
    render(
      <AppointmentsManager
        initialAppointments={[
          makeAppointment("late", { clientName: "Tarde", start_time: "15:00" }),
          makeAppointment("early", { clientName: "Temprano", start_time: "08:30" }),
        ]}
      />
    );
    const early = screen.getByText("Temprano");
    const late = screen.getByText("Tarde");
    expect(early.compareDocumentPosition(late) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("filtra por estado y vuelve a mostrar todas con 'Todas'", () => {
    render(<AppointmentsManager initialAppointments={appointments} />);

    fireEvent.click(button(/^confirmada$/i));
    expect(screen.getByText("Bruno Díaz")).toBeInTheDocument();
    expect(screen.queryByText("Ana Pérez")).not.toBeInTheDocument();
    expect(screen.queryByText("Carla Gómez")).not.toBeInTheDocument();
    expect(screen.queryByText("Diego Ruiz")).not.toBeInTheDocument();

    fireEvent.click(button(/^cancelada$/i));
    expect(screen.getByText("Diego Ruiz")).toBeInTheDocument();
    expect(screen.queryByText("Bruno Díaz")).not.toBeInTheDocument();

    fireEvent.click(button(/^todas$/i));
    for (const n of ["Ana Pérez", "Bruno Díaz", "Carla Gómez", "Diego Ruiz"]) {
      expect(screen.getByText(n)).toBeInTheDocument();
    }
  });

  it("busca por nombre de cliente, email o servicio sin distinguir mayúsculas", () => {
    render(<AppointmentsManager initialAppointments={appointments} />);
    const search = getSearchInput();

    fireEvent.change(search, { target: { value: "carla" } });
    expect(screen.getByText("Carla Gómez")).toBeInTheDocument();
    expect(screen.queryByText("Ana Pérez")).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "CORREO.DO" } });
    expect(screen.getByText("Diego Ruiz")).toBeInTheDocument();
    expect(screen.queryByText("Carla Gómez")).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "corte" } });
    expect(screen.getByText("Ana Pérez")).toBeInTheDocument();
    expect(screen.getByText("Diego Ruiz")).toBeInTheDocument();
    expect(screen.queryByText("Bruno Díaz")).not.toBeInTheDocument();
  });

  it("combina filtro de estado y búsqueda", () => {
    render(<AppointmentsManager initialAppointments={appointments} />);

    fireEvent.click(button(/^pendiente$/i));
    fireEvent.change(getSearchInput(), { target: { value: "corte" } });

    expect(screen.getByText("Ana Pérez")).toBeInTheDocument();
    // Diego también tiene "Corte" pero está cancelada
    expect(screen.queryByText("Diego Ruiz")).not.toBeInTheDocument();
  });

  it("no muestra citas ni acciones si nada coincide", () => {
    render(<AppointmentsManager initialAppointments={appointments} />);
    fireEvent.change(getSearchInput(), { target: { value: "zzz-no-existe" } });

    for (const n of ["Ana Pérez", "Bruno Díaz", "Carla Gómez", "Diego Ruiz"]) {
      expect(screen.queryByText(n)).not.toBeInTheDocument();
    }
    expect(queryButton(/^confirmar$/i)).not.toBeInTheDocument();
    expect(queryButton(/^cancelar$/i)).not.toBeInTheDocument();
    expect(screen.getByText("No hay citas que coincidan con tu búsqueda.")).toBeInTheDocument();

    // "Quitar filtros" limpia la búsqueda y vuelve a mostrar todas
    fireEvent.click(button(/quitar filtros/i));
    expect(getSearchInput()).toHaveValue("");
    for (const n of ["Ana Pérez", "Bruno Díaz", "Carla Gómez", "Diego Ruiz"]) {
      expect(screen.getByText(n)).toBeInTheDocument();
    }
  });

  it("muestra el estado vacío cuando el negocio no tiene citas", () => {
    render(<AppointmentsManager initialAppointments={[]} />);
    expect(screen.getByText("Aún no tienes citas")).toBeInTheDocument();
    expect(queryButton(/quitar filtros/i)).not.toBeInTheDocument();
  });
});

// Antes de las citas de prueba (2026-03-10 09:00) y después de ellas.
const BEFORE = { date: "2026-03-01", time: "08:00" };
const AFTER = { date: "2026-03-20", time: "12:00" };

type Appt = ReturnType<typeof makeAppointment>;
const renderAt = (now: { date: string; time: string }, list: Appt[]) =>
  render(<AppointmentsManager initialAppointments={list} today={now.date} now={now} />);

describe("AppointmentsManager - acciones disponibles por estado", () => {
  it("pendiente: Confirmar y Cancelar, sin Completar ni Registrar pago", () => {
    renderAt(BEFORE, [makeAppointment("a1", { status: "pending" })]);
    expect(button(/^confirmar$/i)).toBeInTheDocument();
    expect(button(/^cancelar$/i)).toBeInTheDocument();
    expect(queryButton(/^completar$/i)).not.toBeInTheDocument();
    expect(queryButton(/registrar pago/i)).not.toBeInTheDocument();
    expect(queryButton(/reactivar/i)).not.toBeInTheDocument();
  });

  it("confirmada futura: Cancelar, pero todavía no Completar", () => {
    renderAt(BEFORE, [makeAppointment("a1", { status: "confirmed" })]);
    expect(button(/^cancelar$/i)).toBeInTheDocument();
    expect(queryButton(/^completar$/i)).not.toBeInTheDocument();
    expect(queryButton(/^confirmar$/i)).not.toBeInTheDocument();
  });

  it("confirmada cuya hora ya pasó: Completar", () => {
    renderAt(AFTER, [makeAppointment("a1", { status: "confirmed" })]);
    expect(button(/^completar$/i)).toBeInTheDocument();
    expect(queryButton(/reactivar/i)).not.toBeInTheDocument();
  });

  it("completada: Registrar pago, sin Cancelar ni Reactivar (ya pasó)", () => {
    renderAt(AFTER, [makeAppointment("a1", { status: "completed" })]);
    expect(button(/registrar pago/i)).toBeInTheDocument();
    expect(queryButton(/reactivar/i)).not.toBeInTheDocument();
    expect(queryButton(/^cancelar$/i)).not.toBeInTheDocument();
  });

  it("completada y pagada por PayPal: badge Pagado y sin Registrar pago", () => {
    renderAt(AFTER, [
      makeAppointment("a1", {
        status: "completed",
        payments: [{ amount: 8.33, currency: "USD", status: "completed", is_deposit: false }],
      }),
    ]);
    expect(screen.getByText("Pagado")).toBeInTheDocument();
    expect(queryButton(/registrar pago/i)).not.toBeInTheDocument();
  });

  it("cancelada futura: Reactivar; reembolso de depósito solo si estaba pagado", () => {
    const { unmount } = renderAt(BEFORE, [
      makeAppointment("a1", { status: "cancelled", deposit_amount: 200, deposit_status: "paid" }),
    ]);
    expect(button(/reactivar/i)).toBeInTheDocument();
    expect(button(/reembolsado/i)).toBeInTheDocument();
    expect(queryButton(/^cancelar$/i)).not.toBeInTheDocument();
    unmount();

    renderAt(BEFORE, [
      makeAppointment("a2", { status: "cancelled", deposit_amount: 200, deposit_status: "unpaid" }),
    ]);
    expect(queryButton(/reembolsado/i)).not.toBeInTheDocument();
  });

  it("no ofrece Reactivar en citas pasadas ni con depósito reembolsado", () => {
    const { unmount } = renderAt(AFTER, [makeAppointment("a1", { status: "cancelled" })]);
    expect(queryButton(/reactivar/i)).not.toBeInTheDocument();
    unmount();

    renderAt(BEFORE, [
      makeAppointment("a2", { status: "cancelled", deposit_amount: 200, deposit_status: "refunded" }),
    ]);
    expect(queryButton(/reactivar/i)).not.toBeInTheDocument();
  });

  it("muestra el teléfono del cliente y el motivo de cancelación", () => {
    renderAt(BEFORE, [
      makeAppointment("a1", { status: "cancelled", phone: "809-555-1234", cancellation_reason: "Lluvia" }),
    ]);
    expect(screen.getByRole("link", { name: "809-555-1234" })).toHaveAttribute("href", "tel:809-555-1234");
    expect(screen.getByText("Lluvia")).toBeInTheDocument();
  });
});

describe("AppointmentsManager - cambios de estado en el servidor", () => {
  it("Confirmar llama a la ruta del panel y habilita Cancelar sin Confirmar", async () => {
    mockFetch.mockResolvedValue(ok({ ok: true, status: "confirmed", emailSent: true }));
    renderAt(BEFORE, [makeAppointment("a1", { status: "pending" })]);

    fireEvent.click(button(/^confirmar$/i));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/correo/)));
    expect(lastCall()).toEqual({ url: "/api/panel/appointments/a1", body: { action: "confirm" } });
    expect(queryButton(/^confirmar$/i)).not.toBeInTheDocument();
  });

  it("Completar actualiza a 'completed' y habilita Registrar pago", async () => {
    mockFetch.mockResolvedValue(ok({ ok: true }));
    renderAt(AFTER, [makeAppointment("a1", { status: "confirmed" })]);

    fireEvent.click(button(/^completar$/i));

    await waitFor(() => expect(button(/registrar pago/i)).toBeInTheDocument());
    expect(lastCall().body).toEqual({ action: "complete" });
  });

  it("Cancelar pide confirmación en un diálogo y envía el motivo", async () => {
    mockFetch.mockResolvedValue(ok({ ok: true, emailSent: true }));
    renderAt(BEFORE, [makeAppointment("a1", { status: "pending" })]);

    fireEvent.click(button(/^cancelar$/i));
    expect(mockFetch).not.toHaveBeenCalled();

    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/motivo/i), { target: { value: "Emergencia" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /^cancelar cita$/i }));

    await waitFor(() => expect(button(/reactivar/i)).toBeInTheDocument());
    expect(lastCall().body).toEqual({ action: "cancel", reason: "Emergencia" });
    expect(screen.getByText("Emergencia")).toBeInTheDocument();
  });

  it("Volver en el diálogo no cancela nada", async () => {
    renderAt(BEFORE, [makeAppointment("a1", { status: "pending" })]);
    fireEvent.click(button(/^cancelar$/i));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^volver$/i }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mockFetch).not.toHaveBeenCalled();
    expect(button(/^confirmar$/i)).toBeInTheDocument();
  });

  it("Reactivar vuelve la cita a 'pending'", async () => {
    mockFetch.mockResolvedValue(ok({ ok: true }));
    renderAt(BEFORE, [makeAppointment("a1", { status: "cancelled" })]);

    fireEvent.click(button(/reactivar/i));

    await waitFor(() => expect(button(/^confirmar$/i)).toBeInTheDocument());
    expect(lastCall().body).toEqual({ action: "reactivate" });
  });

  it("si el servidor falla muestra el error y no cambia el estado", async () => {
    mockFetch.mockResolvedValue(fail("Sin permiso", 403));
    renderAt(BEFORE, [makeAppointment("a1", { status: "pending" })]);

    fireEvent.click(button(/^confirmar$/i));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Sin permiso"));
    expect(toast.success).not.toHaveBeenCalled();
    expect(button(/^confirmar$/i)).toBeInTheDocument();
  });

  it("la cita cambiada sigue respetando el filtro activo", async () => {
    mockFetch.mockResolvedValue(ok({ ok: true }));
    renderAt(BEFORE, [makeAppointment("a1", { status: "pending", clientName: "Ana Pérez" })]);
    fireEvent.click(button(/^pendiente$/i));
    fireEvent.click(button(/^confirmar$/i));

    await waitFor(() => expect(screen.queryByText("Ana Pérez")).not.toBeInTheDocument());
  });
});

describe("AppointmentsManager - registrar pago", () => {
  const completed = (overrides: Parameters<typeof makeAppointment>[1] = {}) =>
    makeAppointment("a1", { status: "completed", price: 800, ...overrides });

  async function openDialog() {
    fireEvent.click(button(/registrar pago/i));
    return screen.findByRole("dialog");
  }

  it("prellena el saldo pendiente y registra en efectivo", async () => {
    mockFetch.mockResolvedValue(
      ok({ ok: true, payment: { amount: 500, currency: "DOP", status: "completed", is_deposit: false, method: "cash" } })
    );
    renderAt(AFTER, [
      completed({ payments: [{ amount: 300, currency: "DOP", status: "completed", is_deposit: false }] }),
    ]);

    const dialog = await openDialog();
    const amount = within(dialog).getByLabelText(/monto/i);
    expect(amount).toHaveValue(500);

    fireEvent.click(within(dialog).getByRole("radio", { name: "Efectivo" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /^registrar pago$/i }));

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(lastCall().body).toEqual({ action: "register-payment", amount: 500, method: "cash" });
    // Queda pagada: badge y sin botón para repetir el cobro
    await waitFor(() => expect(screen.getByText("Pagado")).toBeInTheDocument());
    expect(queryButton(/registrar pago/i)).not.toBeInTheDocument();
  });

  it("un depósito de PayPal pagado se descuenta del saldo", async () => {
    renderAt(AFTER, [
      completed({
        deposit_amount: 200,
        deposit_status: "paid",
        payments: [{ amount: 3.33, currency: "USD", status: "completed", is_deposit: true }],
      }),
    ]);
    const dialog = await openDialog();
    expect(within(dialog).getByLabelText(/monto/i)).toHaveValue(600);
  });

  it("no deja registrar más que el saldo", async () => {
    renderAt(AFTER, [completed()]);
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/monto/i), { target: { value: "900" } });
    expect(within(dialog).getByText(/no puede superar el saldo/i)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /^registrar pago$/i })).toBeDisabled();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it.each(["", "0", "-10"])("rechaza un monto inválido (%s)", async (value) => {
    renderAt(AFTER, [completed()]);
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText(/monto/i), { target: { value } });
    expect(within(dialog).getByRole("button", { name: /^registrar pago$/i })).toBeDisabled();
  });

  it("muestra error si el servidor lo rechaza y mantiene el diálogo", async () => {
    mockFetch.mockResolvedValue(fail("El monto supera el saldo pendiente", 400));
    renderAt(AFTER, [completed()]);
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: /^registrar pago$/i }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("El monto supera el saldo pendiente"));
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

describe("AppointmentsManager - reembolso de depósito", () => {
  const cancelledWithDeposit = () =>
    makeAppointment("a1", { status: "cancelled", deposit_amount: 200, deposit_status: "paid" });

  it("marca el depósito como reembolsado tras confirmar en el diálogo", async () => {
    mockFetch.mockResolvedValue(ok({ ok: true }));
    renderAt(BEFORE, [cancelledWithDeposit()]);

    fireEvent.click(button(/reembolsado/i));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /ya lo reembolsé/i }));

    await waitFor(() => expect(queryButton(/marcar depósito/i)).not.toBeInTheDocument());
    expect(lastCall().body).toEqual({ action: "refund-deposit" });
    expect(toast.success).toHaveBeenCalled();
    // Con el depósito reembolsado ya no se puede reactivar
    expect(queryButton(/reactivar/i)).not.toBeInTheDocument();
  });

  it("no hace nada si el usuario vuelve atrás", async () => {
    renderAt(BEFORE, [cancelledWithDeposit()]);
    fireEvent.click(button(/reembolsado/i));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^volver$/i }));
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("mantiene la acción disponible si el servidor falla", async () => {
    mockFetch.mockResolvedValue(fail("sin permiso", 403));
    renderAt(BEFORE, [cancelledWithDeposit()]);

    fireEvent.click(button(/reembolsado/i));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /ya lo reembolsé/i }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("sin permiso"));
    // El diálogo sigue abierto y la acción sigue en la lista
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /marcar depósito/i, hidden: true })).toBeInTheDocument();
  });
});
