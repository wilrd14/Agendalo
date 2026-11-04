import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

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
