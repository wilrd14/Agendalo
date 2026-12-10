import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { TimeSelect, timeOptions } from "@/components/availability/time-select";

describe("TimeSelect", () => {
  it("ofrece horas en 24 h cada 15 minutos", () => {
    const opts = timeOptions(15);
    expect(opts).toHaveLength(96);
    expect(opts[0]).toBe("00:00");
    expect(opts).toContain("13:30");
    expect(opts.at(-1)).toBe("23:45");
    expect(opts.some((t) => /AM|PM/i.test(t))).toBe(false);
  });

  it("muestra el valor en 24 h y avisa el cambio", () => {
    const onChange = vi.fn();
    render(<TimeSelect aria-label="Lunes, hasta" value="18:00:00" onChange={onChange} />);
    const select = screen.getByRole("combobox", { name: "Lunes, hasta" });
    expect(select).toHaveValue("18:00");
    fireEvent.change(select, { target: { value: "19:30" } });
    expect(onChange).toHaveBeenCalledWith("19:30");
  });

  it("conserva una hora guardada que no cae en la rejilla", () => {
    render(<TimeSelect aria-label="desde" value="09:10" onChange={() => {}} />);
    const select = screen.getByRole("combobox", { name: "desde" });
    expect(select).toHaveValue("09:10");
    expect(within(select).getByRole("option", { name: "09:10" })).toBeInTheDocument();
  });
});
