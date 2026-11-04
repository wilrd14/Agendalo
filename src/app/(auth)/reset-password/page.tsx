"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AuthErrorMessage,
  AuthHeading,
  friendlyAuthError,
  type FriendlyAuthError,
} from "@/components/auth/auth-parts";

export default function ResetPasswordPage() {
  const router = useRouter();
  const supabase = createClient();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<FriendlyAuthError | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // On mobile/deep-link the recovery session may be applied via a hash;
    // wait briefly, then check for an active recovery user.
    const t = setTimeout(() => {
      supabase.auth.getSession().then(({ data }) => {
        const user = data.session?.user;
        if (user?.email) {
          setReady(true);
        } else {
          setError({
            message: "El enlace no es válido o ha expirado. Solicita uno nuevo.",
            recovery: "reset",
          });
        }
      });
    }, 300);
    return () => clearTimeout(t);
  }, [supabase]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    if (password !== confirmPassword) {
      setError({ message: "Las contraseñas no coinciden" });
      setLoading(false);
      return;
    }
    if (password.length < 8) {
      setError({ message: "La contraseña debe tener al menos 8 caracteres" });
      setLoading(false);
      return;
    }

    const { error } = await supabase.auth.updateUser({ password });

    if (error) {
      setError(friendlyAuthError(error.message));
      setLoading(false);
      return;
    }

    router.push("/login?reset=success");
    router.refresh();
  };

  return (
    <>
      <AuthHeading title="Nueva contraseña" />
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && <AuthErrorMessage id="reset-error" error={error} />}
        <div className="space-y-2">
          <Label htmlFor="password">Nueva contraseña</Label>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-describedby={error ? "reset-hint reset-error" : "reset-hint"}
            required
            disabled={!ready}
          />
          <p id="reset-hint" className="text-sm text-muted-foreground">
            Mínimo 8 caracteres.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirmPassword">Confirmar contraseña</Label>
          <Input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            disabled={!ready}
          />
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={loading || !ready}>
          {loading ? "Guardando..." : "Guardar nueva contraseña"}
        </Button>
      </form>
    </>
  );
}
