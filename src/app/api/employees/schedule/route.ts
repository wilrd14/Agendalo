import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getActiveBusinessPlan, isProPlan } from "@/lib/plans";
import { validateScheduleWindows } from "@/lib/employee-schedule";

export const dynamic = "force-dynamic";

/**
 * Horario propio de un empleado (filas de `availability` con employee_id).
 *
 * - `windows: null` → «Usa el horario del negocio»: borra sus filas.
 * - `windows: [...]` → reemplaza su horario por esas franjas. Solo en Pro,
 *   que es el plan que promete horarios propios.
 *
 * La RLS de availability deja al dueño escribir filas de SU negocio, pero no
 * comprueba que el employee_id sea de ese negocio ni el plan; por eso se
 * escribe aquí, tras verificar ambas cosas. Se usa el cliente con sesión: la
 * RLS sigue aplicando como segunda capa.
 */

const timeSchema = z.string().regex(/^\d{2}:\d{2}$/, "Hora inválida");

const bodySchema = z.object({
  employeeId: z.string().uuid(),
  windows: z
    .array(
      z.object({
        day_of_week: z.number().int().min(0).max(6),
        start_time: timeSchema,
        end_time: timeSchema,
      })
    )
    .max(7 * 6)
    .nullable(),
});

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

function genericError(prefix: string, err: unknown): string {
  const errorId = Date.now().toString(36);
  console.error(`${prefix} [${errorId}]`, err);
  return `No se pudo guardar el horario, intenta de nuevo. (ref: ${errorId})`;
}

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return jsonError("No autorizado", 401);

    let json: unknown;
    try {
      json = await req.json();
    } catch {
      return jsonError("Datos inválidos", 400);
    }
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) return jsonError("Revisa las horas del horario.", 400);
    const { employeeId, windows } = parsed.data;

    const { data: business } = await supabase
      .from("businesses")
      .select("id")
      .eq("owner_id", user.id)
      .maybeSingle();
    if (!business) return jsonError("Negocio no encontrado", 400);

    // El empleado debe ser de este negocio.
    const { data: employee } = await supabase
      .from("employees")
      .select("id")
      .eq("id", employeeId)
      .eq("business_id", business.id)
      .maybeSingle();
    if (!employee) return jsonError("Ese empleado no es de tu negocio.", 404);

    if (windows !== null) {
      const plan = await getActiveBusinessPlan(supabase, business.id);
      if (!isProPlan(plan)) {
        return jsonError(
          "El horario propio por empleado es una función del plan Pro. Mejora tu plan para activarlo.",
          403
        );
      }
      const problem = validateScheduleWindows(windows);
      if (problem) return jsonError(problem, 400);
    }

    const { error: deleteError } = await supabase
      .from("availability")
      .delete()
      .eq("business_id", business.id)
      .eq("employee_id", employeeId);
    if (deleteError) {
      return jsonError(genericError("employees/schedule: delete failed", deleteError), 500);
    }

    if (windows && windows.length > 0) {
      const { error: insertError } = await supabase.from("availability").insert(
        windows.map((w) => ({
          business_id: business.id,
          employee_id: employeeId,
          day_of_week: w.day_of_week,
          start_time: w.start_time,
          end_time: w.end_time,
          is_active: true,
        }))
      );
      if (insertError) {
        return jsonError(genericError("employees/schedule: insert failed", insertError), 500);
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonError(genericError("employees/schedule: unhandled error", err), 500);
  }
}
