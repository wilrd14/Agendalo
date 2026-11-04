import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@/lib/use-supabase-browser", () => ({
  useSupabaseBrowser: () => ({ from: vi.fn() }),
}));

import EmployeesManager from "@/components/employees/employees-manager";

const employee = (i: number) => ({
  id: `e${i}`,
  business_id: "biz-1",
  name: `Empleado ${i}`,
  email: null,
  phone: null,
  specialty: null,
  is_active: true,
});
const team = (n: number) => Array.from({ length: n }, (_, i) => employee(i + 1));

const counter = () => screen.getByText(/empleados · plan/).parentElement!.textContent;

describe("EmployeesManager · contador del plan", () => {
  it("Basic: «1 de 1 empleados · plan Basic»", () => {
    render(<EmployeesManager businessId="biz-1" initialEmployees={team(1)} plan="basic" />);
    expect(counter()).toBe("1 de 1 empleados · plan Basic");
    expect(screen.queryByText(/Básico/)).not.toBeInTheDocument();
  });

  it("Pro: «3 de 5 empleados · plan Pro» y deja añadir", () => {
    render(<EmployeesManager businessId="biz-1" initialEmployees={team(3)} plan="pro" />);
    expect(counter()).toBe("3 de 5 empleados · plan Pro");
    expect(screen.getByRole("button", { name: /Nuevo empleado/ })).not.toBeDisabled();
  });

  it("sin plan: «Sin plan activo: elige uno en Facturación»", () => {
    render(<EmployeesManager businessId="biz-1" initialEmployees={[]} plan={null} />);
    expect(screen.getByText(/Sin plan activo:/).parentElement!.textContent).toContain(
      "Sin plan activo: elige uno en Facturación"
    );
    expect(screen.getByRole("link", { name: "Facturación" })).toHaveAttribute("href", "/billing");
    expect(screen.queryByText(/de prueba/)).not.toBeInTheDocument();
  });

  it("bajó de Pro a Basic con 5 empleados: avisa, no deja añadir y sigue listando", () => {
    render(<EmployeesManager businessId="biz-1" initialEmployees={team(5)} plan="basic" />);
    expect(counter()).toBe("5 de 1 empleados · plan Basic");
    expect(screen.getByRole("status").textContent).toContain(
      "Tienes 5 empleados y el plan Basic permite 1. No puedes añadir más"
    );
    expect(screen.getByRole("button", { name: /Nuevo empleado/ })).toBeDisabled();
    expect(screen.getByText("Empleado 5")).toBeInTheDocument();
  });
});

describe("EmployeesManager · horario por empleado", () => {
  const business = [{ day_of_week: 1, start_time: "09:00:00", end_time: "18:00:00" }];

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("por defecto usa el horario del negocio", () => {
    render(
      <EmployeesManager businessId="biz-1" initialEmployees={team(1)} plan="pro" businessSchedule={business} />
    );
    expect(screen.getByText(/Horario del negocio/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Horario de Empleado 1" }));
    expect(screen.getByRole("radio", { name: /Usa el horario del negocio/ })).toBeChecked();
    expect(screen.queryByRole("list", { name: "Franjas por día" })).not.toBeInTheDocument();
  });

  it("Pro: personaliza con franjas en 24 h y guarda filas propias", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true }) }));
    vi.stubGlobal("fetch", fetchMock);
    render(
      <EmployeesManager businessId="biz-1" initialEmployees={team(1)} plan="pro" businessSchedule={business} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Horario de Empleado 1" }));
    fireEvent.click(screen.getByRole("radio", { name: /Horario propio/ }));

    // Parte del horario del negocio: lunes 09:00 a 18:00.
    expect(screen.getByLabelText("Lunes")).toBeChecked();
    const hasta = screen.getByRole("combobox", { name: "Lunes, franja 1, hasta" });
    expect(hasta).toHaveValue("18:00");
    fireEvent.change(hasta, { target: { value: "13:00" } });
    fireEvent.click(screen.getByLabelText("Martes"));

    fireEvent.click(screen.getByRole("button", { name: "Guardar horario" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, opts] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
    expect(url).toBe("/api/employees/schedule");
    expect(JSON.parse(opts.body)).toEqual({
      employeeId: "e1",
      windows: [
        { day_of_week: 1, start_time: "09:00", end_time: "13:00" },
        { day_of_week: 2, start_time: "09:00", end_time: "18:00" },
      ],
    });
    await waitFor(() => expect(screen.getByText(/Horario propio$/)).toBeInTheDocument());
  });

  it("volver al horario del negocio manda windows null", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true }) }));
    vi.stubGlobal("fetch", fetchMock);
    render(
      <EmployeesManager
        businessId="biz-1"
        initialEmployees={team(1)}
        plan="pro"
        businessSchedule={business}
        initialSchedules={[
          { day_of_week: 3, start_time: "10:00:00", end_time: "14:00:00", employee_id: "e1" },
        ]}
      />
    );
    expect(screen.getByText(/Horario propio$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Horario de Empleado 1" }));
    expect(screen.getByRole("radio", { name: /Horario propio/ })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: /Usa el horario del negocio/ }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar horario" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [, opts] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
    expect(JSON.parse(opts.body)).toEqual({ employeeId: "e1", windows: null });
  });

  it("Basic: el horario propio está bloqueado con «Plan Pro» y enlace a Facturación", () => {
    render(
      <EmployeesManager businessId="biz-1" initialEmployees={team(1)} plan="basic" businessSchedule={business} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Horario de Empleado 1" }));
    expect(screen.getByRole("radio", { name: /Horario propio/ })).toBeDisabled();
    expect(screen.getByText("Plan Pro")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver en Facturación" })).toHaveAttribute("href", "/billing");
    expect(screen.getByRole("button", { name: "Guardar horario" })).toBeDisabled();
  });
});
