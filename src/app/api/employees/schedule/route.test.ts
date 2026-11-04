// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { state } = vi.hoisted(() => ({
  state: {
    user: { id: "owner-1" } as { id: string } | null,
    business: { id: "biz-1" } as { id: string } | null,
    employee: { id: "emp-1" } as { id: string } | null,
    plan: "pro" as "pro" | "basic" | null,
    deletes: [] as { filters: [string, unknown][] }[],
    inserts: [] as any[],
  },
}));

function makeQuery(table: string) {
  const filters: [string, unknown][] = [];
  const q: any = {};
  q.select = vi.fn(() => q);
  q.eq = vi.fn((col: string, val: unknown) => {
    filters.push([col, val]);
    return q;
  });
  q.maybeSingle = vi.fn(async () => ({
    data: table === "businesses" ? state.business : table === "employees" ? state.employee : null,
    error: null,
  }));
  q.delete = vi.fn(() => {
    state.deletes.push({ filters });
    return q;
  });
  q.insert = vi.fn(async (rows: any) => {
    state.inserts.push(rows);
    return { error: null };
  });
  // El delete se espera tras el último .eq().
  q.then = (resolve: any) => resolve({ error: null });
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: (table: string) => makeQuery(table),
  }),
}));

vi.mock("@/lib/plans", () => ({
  getActiveBusinessPlan: vi.fn(async () => state.plan),
  isProPlan: (plan: string | null) => plan === "pro",
}));

import { POST } from "./route";

const EMP = "33333333-3333-4333-8333-333333333333";

function request(body: Record<string, unknown>) {
  return new NextRequest("http://localhost/api/employees/schedule", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ employeeId: EMP, ...body }),
  });
}

const monday = [{ day_of_week: 1, start_time: "09:00", end_time: "13:00" }];

beforeEach(() => {
  state.user = { id: "owner-1" };
  state.business = { id: "biz-1" };
  state.employee = { id: EMP };
  state.plan = "pro";
  state.deletes = [];
  state.inserts = [];
});

describe("POST /api/employees/schedule", () => {
  it("Pro: reemplaza el horario propio del empleado", async () => {
    const res = await POST(request({ windows: monday }));
    expect(res.status).toBe(200);
    expect(state.deletes[0].filters).toEqual([
      ["business_id", "biz-1"],
      ["employee_id", EMP],
    ]);
    expect(state.inserts[0]).toEqual([
      {
        business_id: "biz-1",
        employee_id: EMP,
        day_of_week: 1,
        start_time: "09:00",
        end_time: "13:00",
        is_active: true,
      },
    ]);
  });

  it("windows null: vuelve al horario del negocio (borra sus filas)", async () => {
    const res = await POST(request({ windows: null }));
    expect(res.status).toBe(200);
    expect(state.deletes).toHaveLength(1);
    expect(state.inserts).toHaveLength(0);
  });

  it("volver al horario del negocio también se permite fuera de Pro", async () => {
    state.plan = "basic";
    const res = await POST(request({ windows: null }));
    expect(res.status).toBe(200);
  });

  it("Basic: 403 al personalizar", async () => {
    state.plan = "basic";
    const res = await POST(request({ windows: monday }));
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/plan Pro/);
    expect(state.deletes).toHaveLength(0);
  });

  it("404 si el empleado no es del negocio del dueño", async () => {
    state.employee = null;
    const res = await POST(request({ windows: monday }));
    expect(res.status).toBe(404);
    expect(state.deletes).toHaveLength(0);
  });

  it("401 sin sesión", async () => {
    state.user = null;
    const res = await POST(request({ windows: null }));
    expect(res.status).toBe(401);
  });

  it("400 si las franjas se solapan o terminan antes de empezar", async () => {
    const res = await POST(
      request({
        windows: [
          { day_of_week: 1, start_time: "09:00", end_time: "13:00" },
          { day_of_week: 1, start_time: "12:00", end_time: "15:00" },
        ],
      })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Lunes: hay franjas que se solapan.");
    expect(state.deletes).toHaveLength(0);
  });
});
