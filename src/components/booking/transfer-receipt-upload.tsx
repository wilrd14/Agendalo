"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FileCheck2, Upload } from "lucide-react";
import {
  RECEIPT_ACCEPT,
  receiptFileError,
  type TransferReceiptStatus,
} from "@/lib/transfer-receipt";

/**
 * El cliente sube el comprobante de su transferencia. Se usa en la pantalla
 * «Tu cita está reservada» y en la página del enlace del correo. La
 * credencial es el token secreto de la cita; el archivo va a un bucket
 * privado que solo ve el negocio.
 */
export default function TransferReceiptUpload({
  token,
  businessName,
  initialStatus = null,
  initialNote = null,
}: {
  token: string;
  businessName: string;
  initialStatus?: TransferReceiptStatus | null;
  /** Motivo del rechazo, si el negocio lo escribió. */
  initialNote?: string | null;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<TransferReceiptStatus | null>(initialStatus);
  const [note, setNote] = useState<string | null>(initialNote);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const pick = (picked: File | null) => {
    setError(null);
    if (!picked) {
      setFile(null);
      return;
    }
    const problem = receiptFileError(picked);
    if (problem) {
      setFile(null);
      setError(problem);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    setFile(picked);
  };

  const upload = async () => {
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("token", token);
      form.append("file", file);
      const res = await fetch("/api/appointments/receipt", { method: "POST", body: form });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error ?? "No se pudo subir el comprobante, intenta de nuevo.");
        return;
      }
      setStatus("submitted");
      setNote(null);
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
    } catch {
      setError("No se pudo subir el comprobante. Revisa tu conexión e intenta de nuevo.");
    } finally {
      setLoading(false);
    }
  };

  if (status === "accepted") {
    return (
      <section aria-labelledby="comprobante" className="bg-card p-5 sm:p-6">
        <h3 id="comprobante" className="flex items-center gap-2 text-lg font-bold">
          <FileCheck2 className="size-5" aria-hidden /> Comprobante aceptado
        </h3>
        <p className="mt-2 text-base leading-relaxed">
          {businessName} validó tu transferencia y confirmó tu cita.
        </p>
      </section>
    );
  }

  const sent = status === "submitted";
  const rejected = status === "rejected";

  return (
    <section aria-labelledby="comprobante" className="bg-card p-5 sm:p-6">
      <h3 id="comprobante" className="text-lg font-bold">
        {sent ? "Comprobante enviado" : "Sube tu comprobante"}
      </h3>
      <p className="mt-2 text-base leading-relaxed" aria-live="polite">
        {sent
          ? `${businessName} lo revisará para confirmar tu cita. Si te equivocaste de archivo, puedes subir otro.`
          : rejected
            ? `${businessName} no pudo validar tu comprobante anterior. Sube otro para confirmar tu cita.`
            : `Cuando hagas la transferencia, sube la captura o el PDF aquí y ${businessName} confirmará tu cita.`}
      </p>
      {rejected && note && (
        <p className="mt-3 bg-tone-1 px-4 py-3 text-sm leading-relaxed">
          <span className="font-semibold">Motivo: </span>
          {note}
        </p>
      )}

      <div className="mt-4 flex flex-col gap-3">
        <label
          htmlFor="comprobante-archivo"
          className="flex min-h-14 cursor-pointer items-center gap-3 border border-dashed border-foreground/60 px-4 py-3 text-base hover:bg-muted"
        >
          <Upload className="size-5 flex-none" aria-hidden />
          <span className="min-w-0 break-all">
            {file ? file.name : "Elegir foto o PDF (máx. 5 MB)"}
          </span>
        </label>
        <input
          ref={inputRef}
          id="comprobante-archivo"
          type="file"
          accept={RECEIPT_ACCEPT}
          className="sr-only"
          onChange={(e) => pick(e.target.files?.[0] ?? null)}
        />
        {error && (
          <p role="alert" className="border-l-4 border-destructive bg-destructive/10 px-4 py-3 text-sm">
            {error}
          </p>
        )}
        <Button
          variant="ink"
          size="lg"
          className="h-12 w-full text-base"
          disabled={!file || loading}
          onClick={upload}
        >
          {loading ? "Subiendo..." : sent ? "Reemplazar comprobante" : "Enviar comprobante"}
        </Button>
        <p className="text-sm text-muted-foreground">
          Solo {businessName} podrá ver este archivo.
        </p>
      </div>
    </section>
  );
}
