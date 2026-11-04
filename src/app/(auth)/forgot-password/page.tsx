"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AuthErrorMessage,
  AuthHeading,
  AuthNotice,
  AuthSwitch,
  friendlyAuthError,
  type FriendlyAuthError,
} from "@/components/auth/auth-parts";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<FriendlyAuthError | null>(null);
  const [sent, setSent] = useState(false);
  const router = useRouter();
  const supabase = createClient();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });

    if (error) {
      setError(friendlyAuthError(error.message));
      setLoading(false);
      return;
    }

    setSent(true);
    setLoading(false);
  };

  if (sent) {
    return (
      <>
        <AuthHeading title="Revisa tu correo" />
        <div className="space-y-5">
          <AuthNotice>
            Hemos enviado un enlace para restablecer tu contraseña a{" "}
            <strong className="break-all">{email}</strong>.
          </AuthNotice>
          <p className="text-[15px] text-muted-foreground">
            El enlace vale por un tiempo limitado. Si no llega en unos minutos, mira en spam o pide otro.
          </p>
          <Button onClick={() => router.push("/login")} size="lg" className="w-full">
            Volver a iniciar sesión
          </Button>
        </div>
      </>
    );
  }

  return (
    <>
      <AuthHeading title="Recupera tu contraseña" />
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && <AuthErrorMessage id="forgot-error" error={error} />}
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="tu@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-describedby={error ? "forgot-hint forgot-error" : "forgot-hint"}
            required
          />
          <p id="forgot-hint" className="text-sm text-muted-foreground">
            Te enviaremos un enlace para restablecer tu contraseña.
          </p>
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading ? "Enviando..." : "Enviar enlace de recuperación"}
        </Button>
      </form>
      <AuthSwitch question="¿Recordaste tu contraseña?" href="/login" label="Inicia sesión" />
    </>
  );
}
