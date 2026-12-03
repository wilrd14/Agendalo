import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import OnboardingForm from "./onboarding-form";

const { replace, refresh } = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));

const continuation = () => fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
const fill = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function start(plan: "Basic" | "Pro") {
  render(<OnboardingForm ownerName="María" />);
  expect(screen.getByText("Elige tu plan")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("radio", { name: new RegExp("^" + plan) }));
  fireEvent.click(screen.getByRole("button", { name: "Autorizar prueba en PayPal" }));
  expect(await screen.findByRole("heading", { name: "Datos del negocio" })).toBeInTheDocument();
  fill("Nombre del negocio", "Estudio Azul");
  fill("Teléfono de contacto", "8095550101");
  continuation();
  expect(screen.getByRole("heading", { name: "Crea tu equipo" })).toBeInTheDocument();
}

function completeService() {
  continuation();
  expect(screen.getByRole("heading", { name: "Crea tus servicios" })).toBeInTheDocument();
  fill("Nombre del servicio", "Corte");
  fill("Precio (RD$)", "600");
  continuation();
}

function submitBank() {
  expect(screen.getByRole("heading", { name: "Recibe transferencias" })).toBeInTheDocument();
  fill("Banco", "Banco de ejemplo");
  fill("Titular de la cuenta", "María");
  fill("Número de cuenta", "TEST-001");
  fireEvent.click(screen.getByRole("button", { name: "Crear negocio e iniciar prueba" }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("Registro de un nuevo negocio", () => {
  it("Basic permite un empleado, omite PayPal y guarda los datos bancarios", async () => {
    const fetchMock = vi.fn().mockImplementation((path, init) => path === "/api/onboarding/trial"
      ? Promise.resolve(new Response(JSON.stringify(init?.method === "POST" ? { approved: true } : { trial: null })))
      : Promise.resolve(new Response(JSON.stringify({ success: true }))));
    vi.stubGlobal("fetch", fetchMock);
    await start("Basic");
    expect(screen.queryByRole("button", { name: "Agregar empleado" })).toBeNull();
    completeService();
    expect(screen.queryByText(/Correo electrónico de PayPal/)).toBeNull();
    submitBank();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/billing"));
    const [url, options] = fetchMock.mock.calls.find(([url]) => url === "/api/onboarding")!;
    expect(url).toBe("/api/onboarding");
    expect(JSON.parse(options.body)).toMatchObject({
      plan: "basic",
      business: { slug: "estudio-azul" },
      employees: [{ name: "María" }],
      services: [{ name: "Corte", duration: 30, price: 600 }],
      paypalEmail: null,
      transfer: { number: "TEST-001" },
    });
  });

  it("Pro permite cinco empleados y solicita el correo de PayPal antes del banco", async () => {
    const fetchMock = vi.fn().mockImplementation((path, init) => path === "/api/onboarding/trial"
      ? Promise.resolve(new Response(JSON.stringify(init?.method === "POST" ? { approved: true } : { trial: null })))
      : Promise.resolve(new Response(JSON.stringify({ success: true }))));
    vi.stubGlobal("fetch", fetchMock);
    await start("Pro");
    for (let i = 0; i < 4; i++) {
      fireEvent.click(screen.getByRole("button", { name: "Agregar empleado" }));
      fireEvent.change(screen.getAllByLabelText("Nombre")[i + 1], { target: { value: "Empleado " + (i + 2) } });
    }
    expect(screen.queryByRole("button", { name: "Agregar empleado" })).toBeNull();
    completeService();
    expect(screen.getByRole("heading", { name: "Recibe pagos por PayPal" })).toBeInTheDocument();
    fill(/Correo electrónico de PayPal/, "cobros@example.com");
    expect(within(screen.getByRole("list", { name: "Pasos" })).getByText("5. PayPal")).toBeInTheDocument();
    continuation();
    submitBank();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/billing"));
    const submitted = JSON.parse(fetchMock.mock.calls.find(([url]) => url === "/api/onboarding")![1].body);
    expect(submitted.plan).toBe("pro");
    expect(submitted.employees).toHaveLength(5);
    expect(submitted.paypalEmail).toBe("cobros@example.com");
  });

  it("mantiene el formulario y vuelve al enlace público si el slug está ocupado", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation((path, init) => path === "/api/onboarding/trial"
      ? Promise.resolve(new Response(JSON.stringify(init?.method === "POST" ? { approved: true } : { trial: null })))
      : Promise.resolve(
      new Response(JSON.stringify({ error: "Ese enlace ya está en uso.", field: "slug" }), { status: 409 }),
    )));
    await start("Basic");
    completeService();
    submitBank();
    expect(await screen.findByRole("alert")).toHaveTextContent("Ese enlace ya está en uso");
    expect(screen.getByLabelText("Tu enlace público")).toHaveValue("estudio-azul");
    expect(replace).not.toHaveBeenCalled();
  });
});
