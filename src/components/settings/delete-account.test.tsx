import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import DeleteAccount from "./delete-account";

afterEach(() => vi.unstubAllGlobals());

describe("Cerrar cuenta", () => {
  it("requiere una contraseña y confirmación explícita antes de enviar", async () => {
    const request = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ deleted: true }) });
    vi.stubGlobal("fetch", request);
    render(<DeleteAccount />);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar cuenta" }));
    expect(await screen.findByRole("dialog")).toBeVisible();
    const remove = screen.getByRole("button", { name: "Eliminar mi cuenta" });
    expect(remove).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Contraseña actual"), { target: { value: "password" } });
    fireEvent.change(screen.getByLabelText("Escribe ELIMINAR para confirmar"), { target: { value: "eliminar" } });
    expect(remove).toBeDisabled();
    expect(request).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Escribe ELIMINAR para confirmar"), { target: { value: "ELIMINAR" } });
    expect(remove).toBeEnabled();
    fireEvent.click(remove);
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][0]).toBe("/api/account/delete");
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ password: "password", confirmation: "ELIMINAR" });
  });
});
