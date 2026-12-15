import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { createServiceClient } from "@/lib/supabase/server";
import { getClientIp, isRateLimited } from "@/lib/rate-limit";
import { readBoundedMultipart, UploadLimitError } from "@/lib/image-upload";
import {
  RECEIPT_BUCKET,
  RECEIPT_MAX_SIZE,
  isReceiptType,
  matchesReceiptType,
  receiptPath,
} from "@/lib/transfer-receipt";

export const dynamic = "force-dynamic";

/**
 * El cliente sube el comprobante de su transferencia. La credencial es el
 * token secreto de la cita (el mismo del enlace de cancelar del correo); no
 * hace falta sesión. Todo se valida aquí con service role: tipo y tamaño del
 * archivo, firma del contenido, que la cita siga pendiente y que el negocio
 * cobre por transferencia. El archivo va a un bucket privado.
 */

const RATE_LIMIT = { limit: 10, windowMinutes: 10 };

const MESSAGES = {
  notPending: "Esta cita ya no está pendiente, así que no hace falta el comprobante.",
  accepted: "El negocio ya aceptó tu comprobante.",
  noTransfer: "Este negocio no recibe pagos por transferencia.",
} as const;

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

export async function POST(req: NextRequest) {
  try {
    let form: FormData;
    try {
      form = await readBoundedMultipart(req, RECEIPT_MAX_SIZE + 64 * 1024);
    } catch (err) {
      if (err instanceof UploadLimitError) {
        return jsonError("El archivo supera los 5 MB.", 413);
      }
      return jsonError("No pudimos leer el archivo, intenta de nuevo.", 400);
    }

    const token = form.get("token");
    const file = form.get("file");
    if (typeof token !== "string" || token.length < 16 || token.length > 100) {
      return jsonError("Enlace de la cita inválido.", 400);
    }
    if (!(file instanceof File) || !isReceiptType(file.type)) {
      return jsonError("Sube una foto (JPG, PNG o WebP) o un PDF.", 400);
    }
    if (file.size > RECEIPT_MAX_SIZE) {
      return jsonError("El archivo supera los 5 MB.", 400);
    }
    if (file.size === 0) {
      return jsonError("El archivo está vacío.", 400);
    }

    const supabase = createServiceClient();

    const limited = await isRateLimited(
      supabase,
      "appointments/receipt",
      getClientIp(req),
      RATE_LIMIT
    );
    if (limited) {
      return jsonError("Demasiados intentos. Intenta de nuevo en unos minutos.", 429);
    }

    const { data: appointment } = await supabase
      .from("appointments")
      .select("id, business_id, status, transfer_receipt_status, transfer_receipt_path")
      .eq("cancel_token", token)
      .maybeSingle();
    if (!appointment) {
      return jsonError("No encontramos esta cita.", 404);
    }
    if (appointment.transfer_receipt_status === "accepted") {
      return jsonError(MESSAGES.accepted, 409);
    }
    if (appointment.status !== "pending") {
      return jsonError(MESSAGES.notPending, 409);
    }

    const { data: transfer } = await supabase
      .from("business_payment_methods")
      .select("id")
      .eq("business_id", appointment.business_id)
      .eq("type", "transfer")
      .eq("is_enabled", true)
      .maybeSingle();
    if (!transfer) {
      return jsonError(MESSAGES.noTransfer, 409);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!matchesReceiptType(file.type, bytes)) {
      return jsonError("El archivo no parece una imagen o PDF válido.", 400);
    }

    const path = receiptPath(appointment.business_id, appointment.id, randomUUID(), file.type);
    const { error: uploadError } = await supabase.storage
      .from(RECEIPT_BUCKET)
      .upload(path, bytes, { contentType: file.type, upsert: false });
    if (uploadError) {
      console.error("appointments/receipt: upload failed", uploadError.message);
      return jsonError("No se pudo subir el comprobante, intenta de nuevo.", 500);
    }

    const uploadedAt = new Date().toISOString();
    const { error: updateError } = await supabase
      .from("appointments")
      .update({
        transfer_receipt_path: path,
        transfer_receipt_status: "submitted",
        transfer_receipt_uploaded_at: uploadedAt,
        transfer_receipt_note: null,
      })
      .eq("id", appointment.id)
      .eq("status", "pending");
    if (updateError) {
      await supabase.storage.from(RECEIPT_BUCKET).remove([path]);
      console.error("appointments/receipt: update failed", updateError.code);
      return jsonError("No se pudo guardar el comprobante, intenta de nuevo.", 500);
    }

    // El comprobante anterior (rechazado o reemplazado) ya no se usa.
    const previous = appointment.transfer_receipt_path as string | null;
    if (previous && previous !== path) {
      await supabase.storage.from(RECEIPT_BUCKET).remove([previous]);
    }

    return NextResponse.json({ ok: true, status: "submitted", uploadedAt }, { status: 201 });
  } catch (err) {
    const ref = Date.now().toString(36);
    console.error(`appointments/receipt [${ref}]`, err);
    return jsonError(`No se pudo subir el comprobante, intenta de nuevo. (ref: ${ref})`, 500);
  }
}
