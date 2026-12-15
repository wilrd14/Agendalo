import { describe, it, expect } from "vitest";
import {
  RECEIPT_MAX_SIZE,
  matchesReceiptType,
  receiptFileError,
  receiptPath,
} from "./transfer-receipt";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const PDF = new TextEncoder().encode("%PDF-1.7\n");

describe("transfer-receipt", () => {
  it("acepta imágenes y PDF cuya firma coincide con el tipo", () => {
    expect(matchesReceiptType("image/png", PNG)).toBe(true);
    expect(matchesReceiptType("application/pdf", PDF)).toBe(true);
  });

  it("rechaza un archivo que dice ser PDF pero no lo es, y tipos no permitidos", () => {
    expect(matchesReceiptType("application/pdf", PNG)).toBe(false);
    expect(matchesReceiptType("image/png", PDF)).toBe(false);
    expect(matchesReceiptType("image/gif", PNG)).toBe(false);
    expect(matchesReceiptType("text/html", PDF)).toBe(false);
  });

  it("valida tipo y tamaño en el navegador", () => {
    expect(receiptFileError({ type: "image/jpeg", size: 1000 })).toBeNull();
    expect(receiptFileError({ type: "image/svg+xml", size: 1000 })).toMatch(/PDF/);
    expect(receiptFileError({ type: "application/pdf", size: RECEIPT_MAX_SIZE + 1 })).toMatch(/5 MB/);
    expect(receiptFileError({ type: "application/pdf", size: 0 })).toMatch(/vacío/);
  });

  it("guarda el archivo bajo el negocio y la cita", () => {
    expect(receiptPath("biz", "appt", "id", "application/pdf")).toBe("biz/appt/id.pdf");
    expect(receiptPath("biz", "appt", "id", "image/jpeg")).toBe("biz/appt/id.jpg");
  });
});
