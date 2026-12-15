import { matchesImageType } from "@/lib/image-upload";

/**
 * Comprobante de transferencia de una cita: tipos, tamaño y ruta en el
 * bucket privado. El bucket no tiene políticas de storage; solo el servidor
 * (service role) sube y firma enlaces.
 */

export const RECEIPT_BUCKET = "transfer-receipts";
export const RECEIPT_MAX_SIZE = 5 * 1024 * 1024; // 5 MB
/** Minutos que dura el enlace firmado con el que el dueño ve el comprobante. */
export const RECEIPT_LINK_SECONDS = 5 * 60;

export type TransferReceiptStatus = "submitted" | "accepted" | "rejected";

export const receiptExtensions: Readonly<Record<string, string>> = Object.freeze({
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "application/pdf": "pdf",
});

/** Lo que acepta el input del navegador (accept=). */
export const RECEIPT_ACCEPT = Object.keys(receiptExtensions).join(",");

export function isReceiptType(mime: string): boolean {
  return Object.hasOwn(receiptExtensions, mime);
}

/** El contenido debe coincidir con el tipo declarado (firma del archivo). */
export function matchesReceiptType(mime: string, bytes: Uint8Array): boolean {
  if (!isReceiptType(mime)) return false;
  if (mime === "application/pdf") {
    // "%PDF-"
    const marker = [0x25, 0x50, 0x44, 0x46, 0x2d];
    return bytes.length >= marker.length && marker.every((b, i) => bytes[i] === b);
  }
  return matchesImageType(mime, bytes);
}

export function receiptPath(businessId: string, appointmentId: string, id: string, mime: string) {
  return `${businessId}/${appointmentId}/${id}.${receiptExtensions[mime]}`;
}

/** Validación del lado del navegador, antes de subir (el servidor repite todo). */
export function receiptFileError(file: { type: string; size: number }): string | null {
  if (!isReceiptType(file.type)) return "Sube una foto (JPG, PNG o WebP) o un PDF.";
  if (file.size > RECEIPT_MAX_SIZE) return "El archivo supera los 5 MB.";
  if (file.size === 0) return "El archivo está vacío.";
  return null;
}
