import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/server";
import { BLOCKING_STATUSES } from "@/lib/booking";

export const dynamic = "force-dynamic";

/**
 * Horas ocupadas de un negocio en un día, para que la reserva pública no
 * ofrezca horas ya tomadas. El público no puede leer `appointments` (RLS), así
 * que se consulta con service role y se devuelven solo los intervalos
 * [{ start, end }]: sin ids, clientes ni ningún otro dato.
 */

const querySchema = z.object({
  businessId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(req: NextRequest) {
  const parsed = querySchema.safeParse({
    businessId: req.nextUrl.searchParams.get("businessId"),
    date: req.nextUrl.searchParams.get("date"),
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Parámetros inválidos" },
      { status: 400, headers: NO_STORE }
    );
  }
  const { businessId, date } = parsed.data;

  try {
    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("appointments")
      .select("start_time, end_time, employee_id")
      .eq("business_id", businessId)
      .eq("date", date)
      .in("status", [...BLOCKING_STATUSES])
      .order("start_time");

    if (error) throw error;

    const busy = (data ?? []).map((a) => ({
      start: String(a.start_time).slice(0, 5),
      end: String(a.end_time).slice(0, 5),
      employee_id: (a.employee_id as string | null) ?? null,
    }));

    return NextResponse.json({ busy }, { headers: NO_STORE });
  } catch (err) {
    console.error("availability: query failed", err);
    return NextResponse.json(
      { error: "No se pudo consultar la disponibilidad." },
      { status: 500, headers: NO_STORE }
    );
  }
}
