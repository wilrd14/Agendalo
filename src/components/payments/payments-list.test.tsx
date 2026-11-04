import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { configure, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { format } from "date-fns";
import { es } from "date-fns/locale";

const { mockSave, mockAutoTable } = vi.hoisted(() => ({
  mockSave: vi.fn(),
  mockAutoTable: vi.fn(),
}));

// jsPDF se importa dinámicamente al exportar; lo sustituimos por un doble.
vi.mock("jspdf", () => ({
  default: class {
    setFontSize = vi.fn();
    setTextColor = vi.fn();
    text = vi.fn();
    save = mockSave;
  },
}));
vi.mock("jspdf-autotable", () => ({ autoTable: mockAutoTable }));

import PaymentsList, { type PaymentRow } from "@/components/payments/payments-list";

function makePayment(
  id: string,
  overrides: Partial<PaymentRow> & { serviceName?: string | null; clientName?: string } = {}
): PaymentRow {
  const { serviceName = `Servicio ${id}`, clientName = `Cliente ${id}`, ...rest } = overrides;
  return {
    id,
    amount: 1000,
    currency: "DOP",
    method: "transfer",
    status: "completed",
    paypal_transaction_id: null,
    is_deposit: false,
    created_at: "2026-03-10T15:00:00.000Z",
    appointment_id: `appt-${id}`,
    appointments:
      serviceName === null
        ? null
        : {
            start_time: "09:00:00",
            date: "2026-03-10",
            services: { name: serviceName },
            users: { full_name: clientName },
          },
    ...rest,
  };
}

const payments: PaymentRow[] = [
  makePayment("p1", { serviceName: "Corte", clientName: "Ana Pérez", status: "completed", method: "paypal", paypal_transaction_id: "PAYID-ABC123", amount: 1500 }),
  makePayment("p2", { serviceName: "Barba", status: "pending", amount: 500, created_at: "2026-04-02T15:00:00.000Z" }),
  makePayment("p3", { serviceName: "Tinte", status: "failed", amount: 250 }),
  makePayment("p4", { serviceName: "Depósito tinte", status: "refunded", is_deposit: true, amount: 500.5 }),
];

function renderList(plan: "basic" | "pro" | null = "pro", rows = payments) {
  return render(<PaymentsList payments={rows} defaultCurrency="DOP" plan={plan} />);
}

const button = (name: RegExp) => screen.getByRole("button", { name });
const getSearchInput = () => screen.queryByRole("searchbox") ?? screen.getByRole("textbox");
const csvButton = () => button(/csv/i);
const pdfButton = () => button(/pdf/i);

let createObjectURL: ReturnType<typeof vi.fn>;
let clickSpy: ReturnType<typeof vi.spyOn>;

// Los componentes con diálogos/portales tardan en montarse la primera vez y,
// bajo carga (p. ej. con --coverage), el timeout por defecto de 5 s es justo.
vi.setConfig({ testTimeout: 20_000 });
configure({ asyncUtilTimeout: 5000 });

beforeEach(() => {
  mockSave.mockReset();
  mockAutoTable.mockReset();
  createObjectURL = vi.fn(() => "blob:csv");
  Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
  clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function exportCsvAndRead() {
  fireEvent.click(csvButton());
  expect(createObjectURL).toHaveBeenCalledTimes(1);
  const blob = createObjectURL.mock.calls[0][0] as Blob;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
  return { blob, bytes, text, anchor: clickSpy.mock.instances[0] as HTMLAnchorElement };
}

describe("PaymentsList - métricas y listado", () => {
  /** Devuelve el valor (<dd>) asociado a una etiqueta (<dt>) de las métricas. */
  const metric = (label: string) => screen.getByText(label).closest("div")!.querySelector("dd")!;

  it("suma solo los pagos completados", () => {
    renderList();
    // p1 completado (1500); pendiente, fallido y reembolsado no cuentan
    expect(metric("Ingresos cobrados")).toHaveTextContent("RD$1,500.00");
    expect(metric("Ingresos cobrados")).not.toHaveTextContent("US$");
    expect(metric("Completados")).toHaveTextContent("1");
    expect(metric("Pendientes")).toHaveTextContent("1");
    expect(metric("Registros")).toHaveTextContent("4");
  });

  it("separa los ingresos por moneda en vez de sumar DOP y USD", () => {
    renderList("pro", [
      makePayment("d1", { amount: 800, currency: "DOP" }),
      makePayment("u1", { amount: 8.33, currency: "USD", method: "paypal", is_deposit: true }),
      makePayment("u2", { amount: 8.33, currency: "USD", method: "paypal", is_deposit: true }),
      makePayment("u3", { amount: 50, currency: "USD", status: "refunded", is_deposit: true }),
    ]);
    const total = metric("Ingresos cobrados");
    expect(total).toHaveTextContent("RD$800.00");
    expect(total).toHaveTextContent("US$16.66");
  });

  it("usa la moneda por defecto cuando no hay pagos y muestra el estado vacío", () => {
    renderList("pro", []);
    expect(metric("Ingresos cobrados")).toHaveTextContent("RD$0.00");
    expect(screen.getByText("No hay pagos registrados.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("muestra el cliente, la fecha de la cita y el método Efectivo", () => {
    renderList("pro", [makePayment("c1", { serviceName: "Uñas", clientName: "Lucía Mena", method: "cash" })]);
    const row = within(screen.getByRole("table")).getByRole("row", { name: /uñas/i });
    expect(within(row).getByText("Lucía Mena")).toBeInTheDocument();
    expect(within(row).getByText(/10\/03\/2026 09:00/)).toBeInTheDocument();
    expect(within(row).getByText("Efectivo")).toBeInTheDocument();
  });

  it("busca por nombre de cliente", () => {
    renderList();
    fireEvent.change(getSearchInput(), { target: { value: "ana pér" } });
    expect(screen.getByText("Corte")).toBeInTheDocument();
    expect(screen.queryByText("Barba")).not.toBeInTheDocument();
  });

  it("muestra cada pago con servicio, monto, tipo, método, estado y referencia", () => {
    renderList();
    const table = screen.getByRole("table");
    const rows = within(table).getAllByRole("row").slice(1); // sin la cabecera
    expect(rows).toHaveLength(payments.length);

    const corte = within(table).getByRole("row", { name: /corte/i });
    expect(within(corte).getByText("RD$1,500.00")).toBeInTheDocument();
    expect(within(corte).getByText("PayPal")).toBeInTheDocument();
    expect(within(corte).getByText("Completado")).toBeInTheDocument();
    expect(within(corte).getByText("PAYID-ABC123")).toBeInTheDocument();
    expect(within(corte).getByText("Pago completo")).toBeInTheDocument();

    const deposito = within(table).getByRole("row", { name: /depósito tinte/i });
    expect(within(deposito).getByText("RD$500.50")).toBeInTheDocument();
    expect(within(deposito).getByText("Depósito")).toBeInTheDocument();
    expect(within(deposito).getByText("Transferencia")).toBeInTheDocument();
    expect(within(deposito).getByText("Reembolsado")).toBeInTheDocument();
    expect(within(deposito).getByText("—")).toBeInTheDocument();
  });
});

describe("PaymentsList - filtros y búsqueda", () => {
  it("filtra por estado y vuelve a mostrar todos", () => {
    renderList();

    fireEvent.click(button(/^pendiente$/i));
    expect(screen.getByText("Barba")).toBeInTheDocument();
    expect(screen.queryByText("Corte")).not.toBeInTheDocument();
    expect(screen.queryByText("Tinte")).not.toBeInTheDocument();

    fireEvent.click(button(/^fallido$/i));
    expect(screen.getByText("Tinte")).toBeInTheDocument();
    expect(screen.queryByText("Barba")).not.toBeInTheDocument();

    fireEvent.click(button(/^reembolsado$/i));
    expect(screen.getByText("Depósito tinte")).toBeInTheDocument();
    expect(screen.queryByText("Tinte")).not.toBeInTheDocument();

    fireEvent.click(button(/^todos$/i));
    for (const name of ["Corte", "Barba", "Tinte", "Depósito tinte"]) {
      expect(screen.getByText(name)).toBeInTheDocument();
    }
  });

  it("busca por ID de transacción sin distinguir mayúsculas", () => {
    renderList();
    fireEvent.change(getSearchInput(), { target: { value: "payid-abc" } });
    expect(screen.getByText("Corte")).toBeInTheDocument();
    expect(screen.queryByText("Barba")).not.toBeInTheDocument();
  });

  it("busca por nombre de servicio", () => {
    renderList();
    fireEvent.change(getSearchInput(), { target: { value: "TINTE" } });
    expect(screen.getByText("Tinte")).toBeInTheDocument();
    expect(screen.getByText("Depósito tinte")).toBeInTheDocument();
    expect(screen.queryByText("Corte")).not.toBeInTheDocument();
  });

  it("busca por fecha en formato dd/MM/yyyy", () => {
    renderList();
    const date = format(new Date("2026-04-02T15:00:00.000Z"), "dd/MM/yyyy");
    fireEvent.change(getSearchInput(), { target: { value: date } });
    expect(screen.getByText("Barba")).toBeInTheDocument();
    expect(screen.queryByText("Corte")).not.toBeInTheDocument();
  });

  it("combina filtro de estado y búsqueda", () => {
    renderList();
    fireEvent.click(button(/^completado$/i));
    fireEvent.change(getSearchInput(), { target: { value: "tinte" } });
    // "Tinte" está fallido y "Depósito tinte" reembolsado: ninguno es completado
    expect(screen.queryByText("Tinte")).not.toBeInTheDocument();
    expect(screen.queryByText("Depósito tinte")).not.toBeInTheDocument();
    expect(screen.queryByText("Corte")).not.toBeInTheDocument();
  });
});

describe("PaymentsList - exportación (plan)", () => {
  it.each(["basic", null] as const)("plan %s: exportar está deshabilitado y se ofrece el plan Pro", (plan) => {
    renderList(plan);
    expect(csvButton()).toBeDisabled();
    expect(pdfButton()).toBeDisabled();
    const links = screen.getAllByRole("link");
    expect(links.some((l) => l.getAttribute("href") === "/billing")).toBe(true);

    fireEvent.click(csvButton());
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("plan pro: exportar está habilitado y no se muestra el upsell", () => {
    renderList("pro");
    expect(csvButton()).toBeEnabled();
    expect(pdfButton()).toBeEnabled();
    expect(screen.queryAllByRole("link").some((l) => l.getAttribute("href") === "/billing")).toBe(false);
  });

  it("plan pro: exportar se deshabilita si el filtro no deja resultados", () => {
    renderList("pro");
    fireEvent.change(getSearchInput(), { target: { value: "no-existe" } });
    expect(csvButton()).toBeDisabled();
    expect(pdfButton()).toBeDisabled();
  });
});

describe("PaymentsList - exportar CSV", () => {
  it("descarga un CSV UTF-8 con BOM, cabeceras y nombre con la fecha", async () => {
    renderList("pro");
    const { blob, bytes, text, anchor } = await exportCsvAndRead();

    expect(blob.type).toMatch(/^text\/csv/);
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(anchor.download).toMatch(/^agendalo-pagos-\d{4}-\d{2}-\d{2}\.csv$/);

    const lines = text.replace(/^﻿/, "").split("\n");
    expect(lines[0]).toBe(
      "Cliente,Servicio,Fecha de la cita,Fecha del cobro,Tipo,Método,Estado,Monto,Referencia"
    );
    // filas + una fila de total por moneda cobrada
    expect(lines).toHaveLength(1 + payments.length + 1);
  });

  it("escribe cliente, fechas, tipo, estado y monto con su moneda, y los totales al final", async () => {
    renderList("pro");
    const { text } = await exportCsvAndRead();
    const lines = text.replace(/^﻿/, "").split("\n");

    const paid = format(new Date("2026-03-10T15:00:00.000Z"), "dd/MM/yyyy");
    // El monto lleva coma de miles, así que va entre comillas
    expect(lines[1]).toBe(
      `Ana Pérez,Corte,10/03/2026 09:00,${paid},Pago completo,PayPal,Completado,"RD$1,500.00",PAYID-ABC123`
    );
    expect(lines[4]).toBe(
      `Cliente p4,Depósito tinte,10/03/2026 09:00,${paid},Depósito,Transferencia,Reembolsado,RD$500.50,—`
    );
    // Solo lo completado suma: el reembolsado, el fallido y el pendiente no
    expect(lines[5]).toBe(`Total cobrado DOP,,,,,,,"RD$1,500.00",`);
  });

  it("da un total por moneda sin mezclar DOP y USD", async () => {
    renderList("pro", [
      makePayment("d1", { amount: 800, currency: "DOP" }),
      makePayment("u1", { amount: 8.33, currency: "USD", method: "paypal", is_deposit: true }),
    ]);
    const { text } = await exportCsvAndRead();
    const lines = text.replace(/^﻿/, "").split("\n");
    expect(lines.slice(-2)).toEqual([
      "Total cobrado DOP,,,,,,,RD$800.00,",
      "Total cobrado USD,,,,,,,US$8.33,",
    ]);
  });

  it("escapa comillas dobles y saltos de línea en los campos", async () => {
    renderList("pro", [makePayment("x", { serviceName: 'Corte "VIP"\ncon barba' })]);
    const { text } = await exportCsvAndRead();
    const body = text.replace(/^﻿/, "").split("\n").slice(1).join("\n");
    expect(body.startsWith('Cliente x,"Corte ""VIP""\ncon barba",')).toBe(true);
  });

  it("usa '—' cuando el pago no tiene cita/servicio asociado", async () => {
    renderList("pro", [makePayment("x", { serviceName: null })]);
    const { text } = await exportCsvAndRead();
    expect(text.replace(/^﻿/, "").split("\n")[1].startsWith("—,—,—,")).toBe(true);
  });

  it("exporta solo las filas visibles según el filtro activo", async () => {
    renderList("pro");
    fireEvent.click(button(/^pendiente$/i));
    const { text } = await exportCsvAndRead();
    const lines = text.replace(/^﻿/, "").split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[1].startsWith("Cliente p2,Barba,")).toBe(true);
  });
});

describe("PaymentsList - exportar PDF", () => {
  it("genera el PDF con las filas filtradas y lo guarda con nombre fechado", async () => {
    renderList("pro");
    fireEvent.click(button(/^fallido$/i));
    fireEvent.click(pdfButton());

    await waitFor(() => expect(mockSave).toHaveBeenCalledTimes(1));
    expect(mockSave.mock.calls[0][0]).toMatch(/^agendalo-pagos-\d{4}-\d{2}-\d{2}\.pdf$/);

    expect(mockAutoTable).toHaveBeenCalledTimes(1);
    const options = mockAutoTable.mock.calls[0][1];
    expect(options.head).toEqual([
      ["Cliente", "Servicio", "Fecha de la cita", "Fecha del cobro", "Tipo", "Método", "Estado", "Monto", "Referencia"],
    ]);
    expect(options.body).toHaveLength(1);
    expect(options.body[0][1]).toBe("Tinte");
    expect(options.body[0][6]).toBe("Fallido");
    expect(options.body[0][7]).toBe("RD$250.00");
    // Un fallido no suma: no hay fila de totales
    expect(options.foot).toEqual([]);
  });

  it("incluye los totales por moneda en el pie", async () => {
    renderList("pro");
    fireEvent.click(pdfButton());
    await waitFor(() => expect(mockAutoTable).toHaveBeenCalledTimes(1));
    const options = mockAutoTable.mock.calls[0][1];
    expect(options.foot).toHaveLength(1);
    expect(options.foot[0][0]).toBe("Total cobrado DOP");
    expect(options.foot[0][7]).toBe("RD$1,500.00");
  });
});
