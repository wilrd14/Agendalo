import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { configure, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { toast } from "sonner";

// Supabase query builder encadenable: from().update().eq() / from().insert()
const { mockFrom, mockUpdate, mockEq, mockInsert } = vi.hoisted(() => {
  const mockEq = vi.fn();
  const mockUpdate = vi.fn(() => ({ eq: mockEq }));
  const mockInsert = vi.fn();
  const mockFrom = vi.fn(() => ({ update: mockUpdate, insert: mockInsert }));
  return { mockFrom, mockUpdate, mockEq, mockInsert };
});

vi.mock("@/lib/use-supabase-browser", () => ({
  useSupabaseBrowser: () => ({ from: mockFrom }),
}));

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
    serviceName: string;
    price: number;
    currency: string;
    deposit_amount: number | null;
    deposit_status: "unpaid" | "paid" | "refunded" | null;
  }> = {}
) {
  const o = {
    status: "pending" as Status,
    date: "2026-03-10",
    start_time: "09:00",
    clientName: `Cliente ${id}`,
    clientEmail: `${id}@example.com`,
    serviceName: "Corte",
    price: 500,
    currency: "DOP",
    deposit_amount: null,
    deposit_status: null,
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
    users: { id: `client-${id}`, full_name: o.clientName, email: o.clientEmail },
    deposit_amount: o.deposit_amount,
    deposit_status: o.deposit_status,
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
  mockFrom.mockClear();
  mockUpdate.mockClear();
  mockEq.mockReset();
  mockInsert.mockReset();
  mockEq.mockResolvedValue({ error: null });
  mockInsert.mockResolvedValue({ error: null });
});

afterEach(() => {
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

describe("AppointmentsManager - acciones disponibles por estado", () => {
  it("pendiente: Confirmar y Cancelar, sin Completar ni Registrar pago", () => {
    render(<AppointmentsManager initialAppointments={[makeAppointment("a1", { status: "pending" })]} />);
    expect(button(/^confirmar$/i)).toBeInTheDocument();
    expect(button(/^cancelar$/i)).toBeInTheDocument();
    expect(queryButton(/^completar$/i)).not.toBeInTheDocument();
    expect(queryButton(/registrar pago/i)).not.toBeInTheDocument();
    expect(queryButton(/reactivar/i)).not.toBeInTheDocument();
  });

  it("confirmada: Completar y Cancelar, sin Confirmar", () => {
    render(<AppointmentsManager initialAppointments={[makeAppointment("a1", { status: "confirmed" })]} />);
    expect(button(/^completar$/i)).toBeInTheDocument();
    expect(button(/^cancelar$/i)).toBeInTheDocument();
    expect(queryButton(/^confirmar$/i)).not.toBeInTheDocument();
    expect(queryButton(/reactivar/i)).not.toBeInTheDocument();
  });

  it("completada: Registrar pago y Reactivar, sin Cancelar", () => {
    render(<AppointmentsManager initialAppointments={[makeAppointment("a1", { status: "completed" })]} />);
    expect(button(/registrar pago/i)).toBeInTheDocument();
    expect(button(/reactivar/i)).toBeInTheDocument();
    expect(queryButton(/^cancelar$/i)).not.toBeInTheDocument();
  });

  it("cancelada: Reactivar; reembolso de depósito solo si estaba pagado", () => {
    const { unmount } = render(
      <AppointmentsManager
        initialAppointments={[makeAppointment("a1", { status: "cancelled", deposit_amount: 200, deposit_status: "paid" })]}
      />
    );
    expect(button(/reactivar/i)).toBeInTheDocument();
    expect(button(/reembolsado/i)).toBeInTheDocument();
    expect(queryButton(/^cancelar$/i)).not.toBeInTheDocument();
    unmount();

    render(
      <AppointmentsManager
        initialAppointments={[makeAppointment("a2", { status: "cancelled", deposit_amount: 200, deposit_status: "unpaid" })]}
      />
    );
    expect(queryButton(/reembolsado/i)).not.toBeInTheDocument();
  });
});

describe("AppointmentsManager - cambios de estado en Supabase", () => {
  it("Confirmar actualiza el estado a 'confirmed' y habilita Completar", async () => {
    render(<AppointmentsManager initialAppointments={[makeAppointment("a1", { status: "pending" })]} />);

    fireEvent.click(button(/^confirmar$/i));

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(mockFrom).toHaveBeenCalledWith("appointments");
    expect(mockUpdate).toHaveBeenCalledWith({ status: "confirmed" });
    expect(mockEq).toHaveBeenCalledWith("id", "a1");
    expect(button(/^completar$/i)).toBeInTheDocument();
    expect(queryButton(/^confirmar$/i)).not.toBeInTheDocument();
  });

  it("Completar actualiza el estado a 'completed' y habilita Registrar pago", async () => {
    render(<AppointmentsManager initialAppointments={[makeAppointment("a1", { status: "confirmed" })]} />);

    fireEvent.click(button(/^completar$/i));

    await waitFor(() => expect(button(/registrar pago/i)).toBeInTheDocument());
    expect(mockUpdate).toHaveBeenCalledWith({ status: "completed" });
    expect(mockEq).toHaveBeenCalledWith("id", "a1");
  });

  it("Cancelar actualiza el estado a 'cancelled' y permite reactivar", async () => {
    render(<AppointmentsManager initialAppointments={[makeAppointment("a1", { status: "pending" })]} />);

    fireEvent.click(button(/^cancelar$/i));

    await waitFor(() => expect(button(/reactivar/i)).toBeInTheDocument());
    expect(mockUpdate).toHaveBeenCalledWith({ status: "cancelled" });
    expect(queryButton(/^confirmar$/i)).not.toBeInTheDocument();
  });

  it("Reactivar vuelve la cita a 'pending'", async () => {
    render(<AppointmentsManager initialAppointments={[makeAppointment("a1", { status: "cancelled" })]} />);

    fireEvent.click(button(/reactivar/i));

    await waitFor(() => expect(button(/^confirmar$/i)).toBeInTheDocument());
    expect(mockUpdate).toHaveBeenCalledWith({ status: "pending" });
  });

  it("si Supabase falla muestra el error y no cambia el estado", async () => {
    mockEq.mockResolvedValue({ error: new Error("RLS bloqueado") });
    render(<AppointmentsManager initialAppointments={[makeAppointment("a1", { status: "pending" })]} />);

    fireEvent.click(button(/^confirmar$/i));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("RLS bloqueado"));
    expect(toast.success).not.toHaveBeenCalled();
    expect(button(/^confirmar$/i)).toBeInTheDocument();
    expect(queryButton(/^completar$/i)).not.toBeInTheDocument();
  });

  it("la cita cambiada sigue respetando el filtro activo", async () => {
    render(
      <AppointmentsManager
        initialAppointments={[makeAppointment("a1", { status: "pending", clientName: "Ana Pérez" })]}
      />
    );
    fireEvent.click(button(/^pendiente$/i));
    fireEvent.click(button(/^confirmar$/i));

    await waitFor(() => expect(screen.queryByText("Ana Pérez")).not.toBeInTheDocument());
  });
});

describe("AppointmentsManager - registrar pago", () => {
  it("inserta el pago con el monto indicado en el prompt", async () => {
    const promptSpy = vi.spyOn(window, "prompt").mockReturnValue("750.5");
    render(
      <AppointmentsManager
        initialAppointments={[makeAppointment("a1", { status: "completed", price: 800, currency: "USD" })]}
      />
    );

    fireEvent.click(button(/registrar pago/i));

    await waitFor(() => expect(mockInsert).toHaveBeenCalledTimes(1));
    // El prompt propone el precio del servicio como valor por defecto
    expect(promptSpy.mock.calls[0][1]).toBe("800");
    expect(mockFrom).toHaveBeenCalledWith("payments");
    expect(mockInsert).toHaveBeenCalledWith({
      business_id: "biz-1",
      appointment_id: "a1",
      amount: 750.5,
      currency: "USD",
      method: "transfer",
      status: "completed",
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it("no inserta nada si se cancela el prompt", () => {
    vi.spyOn(window, "prompt").mockReturnValue(null);
    render(<AppointmentsManager initialAppointments={[makeAppointment("a1", { status: "completed" })]} />);

    fireEvent.click(button(/registrar pago/i));

    expect(mockInsert).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each(["abc", "-10"])("rechaza un monto inválido (%s)", (value) => {
    vi.spyOn(window, "prompt").mockReturnValue(value);
    render(<AppointmentsManager initialAppointments={[makeAppointment("a1", { status: "completed" })]} />);

    fireEvent.click(button(/registrar pago/i));

    expect(mockInsert).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });

  it("muestra error si la inserción falla", async () => {
    vi.spyOn(window, "prompt").mockReturnValue("500");
    mockInsert.mockResolvedValue({ error: new Error("insert falló") });
    render(<AppointmentsManager initialAppointments={[makeAppointment("a1", { status: "completed" })]} />);

    fireEvent.click(button(/registrar pago/i));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("insert falló"));
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("AppointmentsManager - reembolso de depósito", () => {
  const cancelledWithDeposit = () =>
    makeAppointment("a1", { status: "cancelled", deposit_amount: 200, deposit_status: "paid" });

  it("marca el depósito como reembolsado tras confirmar", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<AppointmentsManager initialAppointments={[cancelledWithDeposit()]} />);

    fireEvent.click(button(/reembolsado/i));

    await waitFor(() => expect(queryButton(/reembolsado/i)).not.toBeInTheDocument());
    expect(mockFrom).toHaveBeenCalledWith("appointments");
    expect(mockUpdate).toHaveBeenCalledWith({ deposit_status: "refunded" });
    expect(mockEq).toHaveBeenCalledWith("id", "a1");
    expect(toast.success).toHaveBeenCalled();
  });

  it("no hace nada si el usuario no confirma", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<AppointmentsManager initialAppointments={[cancelledWithDeposit()]} />);

    fireEvent.click(button(/reembolsado/i));

    expect(mockUpdate).not.toHaveBeenCalled();
    expect(button(/reembolsado/i)).toBeInTheDocument();
  });

  it("mantiene la acción disponible si Supabase falla", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    mockEq.mockResolvedValue({ error: new Error("sin permiso") });
    render(<AppointmentsManager initialAppointments={[cancelledWithDeposit()]} />);

    fireEvent.click(button(/reembolsado/i));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("sin permiso"));
    expect(button(/reembolsado/i)).toBeInTheDocument();
  });
});
