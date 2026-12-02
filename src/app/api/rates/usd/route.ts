import { NextResponse } from "next/server";
import { getBancoCentralUsdRate } from "@/lib/divisa";

export const dynamic = "force-dynamic";

/**
 * Tasa USD→DOP del Banco Central de hoy (vía Divisa) para que Configuración
 * la refresque sin recargar. Pública: es un dato público y el servidor la
 * cachea una hora, así que llamarla mucho no gasta la cuota de Divisa.
 */
export async function GET() {
  const rate = await getBancoCentralUsdRate();
  if (!rate) {
    return NextResponse.json({ error: "Tasa no disponible" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json(
    { rate: rate.rate, date: rate.date },
    { headers: { "Cache-Control": "no-store" } },
  );
}
