import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { configure, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";

// Supabase query builder encadenable:
//   from().insert().select().single()
//   from().update().eq()
//   from().delete().eq()
const { mockFrom, mockInsert, mockSingle, mockUpdate, mockDelete, mockEq } = vi.hoisted(() => {
  const mockEq = vi.fn();
  const mockSingle = vi.fn();
  const mockInsert = vi.fn(() => ({ select: () => ({ single: mockSingle }) }));
  const mockUpdate = vi.fn(() => ({ eq: mockEq }));
  const mockDelete = vi.fn(() => ({ eq: mockEq }));
  const mockFrom = vi.fn(() => ({ insert: mockInsert, update: mockUpdate, delete: mockDelete }));
  return { mockFrom, mockInsert, mockSingle, mockUpdate, mockDelete, mockEq };
});

vi.mock("@/lib/use-supabase-browser", () => ({
  useSupabaseBrowser: () => ({ from: mockFrom }),
}));

// ImageUpload sube a Supabase Storage; lo sustituimos por un control mínimo
// que expone el valor actual y permite simular una subida.
vi.mock("@/components/ui/image-upload", () => ({
  default: ({ value, onChange }: { value?: string | null; onChange: (url: string | null) => void }) => (
    <div>
      <output aria-label="Imagen actual">{value ?? "sin imagen"}</output>
      <button type="button" onClick={() => onChange("https://cdn.test/nueva.png")}>
        Simular subida
      </button>
    </div>
  ),
}));

import ServicesManager from "@/components/services/services-manager";

function makeService(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: `Servicio ${id}`,
    description: null as string | null,
    duration_minutes: 30,
    price: 500,
    currency: "DOP",
    is_active: true,
    image_url: null as string | null,
    ...overrides,
  };
}

function renderManager(services = [makeService("s1", { name: "Corte" })]) {
  return render(
    <ServicesManager businessId="biz-1" businessCurrency="DOP" initialServices={services} />
  );
}

const button = (name: RegExp) => screen.getByRole("button", { name });
const queryButton = (name: RegExp) => screen.queryByRole("button", { name });

async function openCreateDialog() {
  fireEvent.click(screen.getAllByRole("button", { name: /nuevo servicio|crear servicio/i })[0]);
  return screen.findByRole("dialog");
}

function fillForm(
  dialog: HTMLElement,
  values: { name?: string; description?: string; duration?: string; price?: string }
) {
  const d = within(dialog);
  if (values.name !== undefined)
    fireEvent.change(d.getByLabelText(/nombre/i), { target: { value: values.name } });
  if (values.description !== undefined)
    fireEvent.change(d.getByLabelText(/descripci[oó]n/i), { target: { value: values.description } });
  if (values.duration !== undefined)
    fireEvent.change(d.getByLabelText(/duraci[oó]n/i), { target: { value: values.duration } });
  if (values.price !== undefined)
    fireEvent.change(d.getByLabelText(/precio/i), { target: { value: values.price } });
}

const submitButton = (dialog: HTMLElement) =>
  within(dialog).getByRole("button", { name: /^(crear|guardar)/i });

// Los componentes con diálogos/portales tardan en montarse la primera vez y,
// bajo carga (p. ej. con --coverage), el timeout por defecto de 5 s es justo.
vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 5000 });

beforeEach(() => {
  mockFrom.mockClear();
  mockInsert.mockClear();
  mockUpdate.mockClear();
  mockDelete.mockClear();
  mockEq.mockReset();
  mockSingle.mockReset();
  mockEq.mockResolvedValue({ error: null });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ServicesManager - listado", () => {
  it("muestra el estado vacío cuando no hay servicios", () => {
    renderManager([]);
    expect(screen.getByText("Sin servicios todavía")).toBeInTheDocument();
    expect(screen.getByText(/aún no tienes servicios/i)).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Servicios" })).not.toBeInTheDocument();
    expect(button(/crear servicio/i)).toBeInTheDocument();
  });

  it("lista cada servicio con duración, precio y conteo de visibles", () => {
    renderManager([
      makeService("s1", { name: "Corte", duration_minutes: 45, price: 1500, description: "Clásico" }),
      makeService("s2", { name: "Barba", is_active: false }),
    ]);
    const items = within(screen.getByRole("list", { name: "Servicios" })).getAllByRole("listitem");
    expect(items).toHaveLength(2);

    const corte = within(items[0]);
    expect(corte.getByRole("heading", { name: "Corte" })).toBeInTheDocument();
    expect(corte.getByText("Clásico")).toBeInTheDocument();
    expect(corte.getAllByText("45 min").length).toBeGreaterThan(0);
    expect(corte.getAllByText("RD$1,500.00").length).toBeGreaterThan(0);

    expect(within(items[1]).getByText("Oculto")).toBeInTheDocument();
    expect(screen.getByText("2 servicios · 1 visible en tu página")).toBeInTheDocument();
  });

  it("los botones de icono tienen aria-label con el nombre del servicio", () => {
    renderManager([
      makeService("s1", { name: "Corte" }),
      makeService("s2", { name: "Barba", is_active: false }),
    ]);
    for (const name of ["Ocultar Corte", "Editar Corte", "Eliminar Corte", "Mostrar Barba", "Editar Barba", "Eliminar Barba"]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-label", name);
    }
  });
});

describe("ServicesManager - crear servicio", () => {
  it("permite abrir el formulario de creación aunque no haya servicios", async () => {
    renderManager([]);
    const dialog = await openCreateDialog();
    expect(within(dialog).getByLabelText(/nombre/i)).toHaveValue("");
  });

  it("deshabilita guardar si falta el nombre, la duración es < 5 o el precio es negativo", async () => {
    renderManager();
    const dialog = await openCreateDialog();

    expect(submitButton(dialog)).toBeDisabled();

    fillForm(dialog, { name: "Manicure" });
    expect(submitButton(dialog)).toBeEnabled();

    fillForm(dialog, { duration: "3" });
    expect(submitButton(dialog)).toBeDisabled();

    fillForm(dialog, { duration: "45", price: "-1" });
    expect(submitButton(dialog)).toBeDisabled();

    fillForm(dialog, { price: "0" });
    expect(submitButton(dialog)).toBeEnabled();
  });

  it("inserta el servicio con la moneda del negocio y lo añade a la lista", async () => {
    mockSingle.mockResolvedValue({
      data: makeService("s2", { name: "Manicure", duration_minutes: 45, price: 900 }),
      error: null,
    });
    renderManager();
    const dialog = await openCreateDialog();

    fillForm(dialog, { name: "Manicure", duration: "45", price: "900" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Simular subida" }));
    fireEvent.click(submitButton(dialog));

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(mockFrom).toHaveBeenCalledWith("services");
    expect(mockInsert).toHaveBeenCalledWith({
      business_id: "biz-1",
      name: "Manicure",
      description: null, // descripción vacía se guarda como null
      duration_minutes: 45,
      price: 900,
      currency: "DOP",
      image_url: "https://cdn.test/nueva.png",
    });
    expect(screen.getByText("Manicure")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("guarda la descripción cuando se proporciona", async () => {
    mockSingle.mockResolvedValue({ data: makeService("s2", { name: "Pedicure" }), error: null });
    renderManager();
    const dialog = await openCreateDialog();

    fillForm(dialog, { name: "Pedicure", description: "Incluye exfoliación" });
    fireEvent.click(submitButton(dialog));

    await waitFor(() => expect(mockInsert).toHaveBeenCalled());
    expect((mockInsert.mock.calls[0] as any[])[0]).toMatchObject({ description: "Incluye exfoliación" });
  });

  it("si la inserción falla muestra el error y mantiene el formulario abierto", async () => {
    mockSingle.mockResolvedValue({ data: null, error: new Error("duplicado") });
    renderManager();
    const dialog = await openCreateDialog();

    fillForm(dialog, { name: "Manicure" });
    fireEvent.click(submitButton(dialog));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("duplicado"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(submitButton(screen.getByRole("dialog"))).toBeEnabled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("Cancelar cierra el formulario sin llamar a Supabase", async () => {
    renderManager();
    const dialog = await openCreateDialog();

    fillForm(dialog, { name: "Algo" });
    fireEvent.click(within(dialog).getByRole("button", { name: /^cancelar$/i }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mockFrom).not.toHaveBeenCalled();
  });
});

describe("ServicesManager - editar servicio", () => {
  it("precarga el formulario y actualiza el servicio existente", async () => {
    renderManager([
      makeService("s1", { name: "Corte", description: "Clásico", duration_minutes: 40, price: 650 }),
    ]);

    fireEvent.click(button(/editar corte/i));
    const dialog = await screen.findByRole("dialog");
    const d = within(dialog);
    expect(d.getByLabelText(/nombre/i)).toHaveValue("Corte");
    expect(d.getByLabelText(/descripci[oó]n/i)).toHaveValue("Clásico");
    expect(d.getByLabelText(/duraci[oó]n/i)).toHaveValue(40);
    expect(d.getByLabelText(/precio/i)).toHaveValue(650);

    fillForm(dialog, { name: "Corte premium", price: "800" });
    fireEvent.click(submitButton(dialog));

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(mockInsert).not.toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledWith({
      name: "Corte premium",
      description: "Clásico",
      duration_minutes: 40,
      price: 800,
      image_url: null,
    });
    expect(mockEq).toHaveBeenCalledWith("id", "s1");
    expect(screen.getByText("Corte premium")).toBeInTheDocument();
    expect(screen.queryByText("Corte")).not.toBeInTheDocument();
  });

  it("conserva image_url existente al editar sin tocar la imagen", async () => {
    renderManager([makeService("s1", { name: "Corte", image_url: "https://cdn.test/vieja.png" })]);

    fireEvent.click(button(/editar corte/i));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("status", { name: "Imagen actual" })).toHaveTextContent("vieja.png");
    fillForm(dialog, { name: "Corte premium" });
    fireEvent.click(submitButton(dialog));

    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
    expect((mockUpdate.mock.calls[0] as any[])[0]).toMatchObject({
      name: "Corte premium",
      image_url: "https://cdn.test/vieja.png",
    });
  });

  it("conserva la nueva imagen en la lista tras editar (no reaparece la anterior)", async () => {
    renderManager([makeService("s1", { name: "Corte", image_url: "https://cdn.test/vieja.png" })]);

    fireEvent.click(button(/editar corte/i));
    let dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("status", { name: "Imagen actual" })).toHaveTextContent("vieja.png");

    fireEvent.click(within(dialog).getByRole("button", { name: "Simular subida" }));
    fireEvent.click(submitButton(dialog));
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
    expect((mockUpdate.mock.calls[0] as any[])[0]).toMatchObject({ image_url: "https://cdn.test/nueva.png" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // Reabrir la edición debe mostrar la imagen recién guardada
    fireEvent.click(button(/editar corte/i));
    dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("status", { name: "Imagen actual" })).toHaveTextContent("nueva.png");
  });

  it("si la actualización falla mantiene los datos originales", async () => {
    mockEq.mockResolvedValue({ error: new Error("sin permiso") });
    renderManager([makeService("s1", { name: "Corte" })]);

    fireEvent.click(button(/editar corte/i));
    const dialog = await screen.findByRole("dialog");
    fillForm(dialog, { name: "Otro nombre" });
    fireEvent.click(submitButton(dialog));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("sin permiso"));
    // El diálogo sigue abierto (modal); al cerrarlo la lista no cambió
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^cancelar$/i }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(queryButton(/editar otro nombre/i)).not.toBeInTheDocument();
    expect(button(/editar corte/i)).toBeInTheDocument();
  });
});

describe("ServicesManager - eliminar servicio", () => {
  it("elimina el servicio tras confirmar", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderManager([makeService("s1", { name: "Corte" }), makeService("s2", { name: "Barba" })]);

    fireEvent.click(button(/eliminar corte/i));

    await waitFor(() => expect(queryButton(/eliminar corte/i)).not.toBeInTheDocument());
    expect(confirmSpy.mock.calls[0][0]).toContain("Corte");
    expect(mockFrom).toHaveBeenCalledWith("services");
    expect(mockDelete).toHaveBeenCalled();
    expect(mockEq).toHaveBeenCalledWith("id", "s1");
    expect(button(/eliminar barba/i)).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalled();
  });

  it("no elimina si el usuario cancela la confirmación", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderManager([makeService("s1", { name: "Corte" })]);

    fireEvent.click(button(/eliminar corte/i));

    expect(mockDelete).not.toHaveBeenCalled();
    expect(button(/eliminar corte/i)).toBeInTheDocument();
  });

  it("mantiene el servicio si Supabase falla", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    mockEq.mockResolvedValue({ error: new Error("tiene citas asociadas") });
    renderManager([makeService("s1", { name: "Corte" })]);

    fireEvent.click(button(/eliminar corte/i));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("tiene citas asociadas"));
    expect(button(/eliminar corte/i)).toBeInTheDocument();
  });
});

describe("ServicesManager - ocultar / mostrar", () => {
  it("alterna is_active y actualiza la acción disponible", async () => {
    renderManager([makeService("s1", { name: "Corte", is_active: true })]);

    fireEvent.click(button(/ocultar corte/i));
    await waitFor(() => expect(button(/mostrar corte/i)).toBeInTheDocument());
    expect(mockUpdate).toHaveBeenLastCalledWith({ is_active: false });
    expect(mockEq).toHaveBeenLastCalledWith("id", "s1");

    fireEvent.click(button(/mostrar corte/i));
    await waitFor(() => expect(button(/ocultar corte/i)).toBeInTheDocument());
    expect(mockUpdate).toHaveBeenLastCalledWith({ is_active: true });
  });

  it("si Supabase falla no cambia la visibilidad", async () => {
    mockEq.mockResolvedValue({ error: new Error("error de red") });
    renderManager([makeService("s1", { name: "Corte", is_active: true })]);

    fireEvent.click(button(/ocultar corte/i));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("error de red"));
    expect(button(/ocultar corte/i)).toBeInTheDocument();
  });
});
