"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export default function DeleteAccount() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  function changeOpen(next: boolean) {
    if (pending) return;
    setOpen(next);
    if (!next) {
      setPassword("");
      setConfirmation("");
      setError("");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !password || confirmation !== "ELIMINAR") return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, confirmation }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.deleted !== true) {
        throw new Error(data?.error ?? "No pudimos confirmar la eliminación. Intenta de nuevo.");
      }
      setOpen(false);
      toast.success("Tu cuenta de Agendalo se eliminó.");
      router.replace("/");
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "No pudimos cerrar la cuenta.");
    } finally {
      setPassword("");
      setPending(false);
    }
  }

  return (
    <Card className="border-destructive/30">
      <CardHeader>
        <CardTitle>Cerrar cuenta</CardTitle>
        <CardDescription>Elimina permanentemente tu cuenta de Agendalo.</CardDescription>
      </CardHeader>
      <CardContent>
        <Dialog open={open} onOpenChange={changeOpen}>
          <DialogTrigger render={<Button type="button" variant="destructive" />}>
            Cerrar cuenta
          </DialogTrigger>
          <DialogContent showCloseButton={!pending}>
            <DialogHeader>
              <DialogTitle>¿Eliminar tu cuenta definitivamente?</DialogTitle>
              <DialogDescription>
                Se eliminarán tu perfil, tus reservas y los negocios que posees, incluidos sus servicios, empleados y citas. Primero intentaremos cancelar tus suscripciones de Agendalo en PayPal. Esta acción no se puede deshacer.
              </DialogDescription>
            </DialogHeader>
            <form className="space-y-4" onSubmit={submit}>
              <div className="space-y-2">
                <Label htmlFor="delete-account-password">Contraseña actual</Label>
                <Input id="delete-account-password" type="password" autoComplete="current-password"
                  value={password} onChange={(e) => setPassword(e.target.value)} required disabled={pending} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="delete-account-confirmation">Escribe ELIMINAR para confirmar</Label>
                <Input id="delete-account-confirmation" autoComplete="off" autoCapitalize="characters" spellCheck={false}
                  value={confirmation} onChange={(e) => setConfirmation(e.target.value)} required disabled={pending} />
              </div>
              {error && <p role="alert" className="text-destructive">{error}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" disabled={pending} onClick={() => changeOpen(false)}>Conservar cuenta</Button>
                <Button type="submit" variant="destructive" disabled={pending || !password || confirmation !== "ELIMINAR"}>
                  {pending ? "Cerrando…" : "Eliminar mi cuenta"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
