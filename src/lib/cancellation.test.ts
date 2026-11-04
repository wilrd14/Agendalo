import { describe, expect, it } from "vitest";
import { cancellationState } from "./cancellation";

const now = { date: "2026-11-09", time: "10:00" };

describe("cancellationState", () => {
  it("permite cancelar si faltan 24 h o más", () => {
    expect(cancellationState({ status: "pending", date: "2026-11-10", start_time: "10:00:00" }, now)).toBe("allowed");
    expect(cancellationState({ status: "confirmed", date: "2026-11-12", start_time: "09:00" }, now)).toBe("allowed");
  });

  it("menos de 24 h: hay que escribir al negocio", () => {
    expect(cancellationState({ status: "confirmed", date: "2026-11-10", start_time: "09:59" }, now)).toBe("too_late");
  });

  it("ya pasó o se completó", () => {
    expect(cancellationState({ status: "confirmed", date: "2026-11-09", start_time: "09:00" }, now)).toBe("past");
    expect(cancellationState({ status: "completed", date: "2026-11-20", start_time: "09:00" }, now)).toBe("past");
  });

  it("ya cancelada", () => {
    expect(cancellationState({ status: "cancelled", date: "2026-11-20", start_time: "09:00" }, now)).toBe("cancelled");
  });
});
