"use client";

import { useState } from "react";
import Link from "next/link";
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

export default function RegisterPage() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<FriendlyAuthError | null>(null);
  const [errorField, setErrorField] = useState<"password" | "confirm" | null>(null);
  const [success, setSuccess] = useState(false);
  const router = useRouter();
  const supabase = createClient();

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setErrorField(null);

    if (password !== confirmPassword) {
      setError({ message: "Las contraseñas no coinciden" });
      setErrorField("confirm");
      setLoading(false);
      return;
    }

    if (password.length < 8) {
      setError({ message: "La contraseña debe tener al menos 8 caracteres" });
      setErrorField("password");
      setLoading(false);
      return;
    }

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: new URL("/auth/confirm", window.location.origin).href,
        data: {
          full_name: fullName,
        },
      },
    });

    if (error) {
      setError(friendlyAuthError(error.message));
      setLoading(false);
      return;
    }

    if (data.session && data.user?.email_confirmed_at) {
      router.replace("/onboarding");
      router.refresh();
      return;
    }
    setSuccess(true);
    setLoading(false);
  };

  if (success) {
    return (
      <>
        <AuthHeading title="Revisa tu correo" />
        <div className="space-y-5">
          <AuthNotice>
            Hemos enviado un email de confirmación a <strong className="break-all">{email}</strong>.
          </AuthNotice>
          <p className="text-[15px] text-muted-foreground">
            Abre el enlace para verificar tu cuenta, elegir un plan y configurar tu negocio.
          </p>
          <Button onClick={() => router.push("/login")} size="lg" className="w-full">
            Ir a iniciar sesión
          </Button>
        </div>
      </>
    );
  }

  return (
    <>
      <AuthHeading title="Crea tu cuenta" lead="14 días de prueba. Tu enlace de reservas listo hoy." />
      <form onSubmit={handleRegister} className="space-y-5">
        {error && <AuthErrorMessage id="register-error" error={error} />}
        <div className="space-y-2">
          <Label htmlFor="fullName">Nombre completo</Label>
          <Input
            id="fullName"
            type="text"
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="tu@email.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Contraseña</Label>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={errorField === "password" ? true : undefined}
            aria-describedby={errorField === "password" ? "password-hint register-error" : "password-hint"}
            required
          />
          <p id="password-hint" className="text-sm text-muted-foreground">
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
            aria-invalid={errorField === "confirm" ? true : undefined}
            aria-describedby={errorField === "confirm" ? "register-error" : undefined}
            required
          />
        </div>
        <Button type="submit" size="lg" className="w-full" disabled={loading}>
          {loading ? "Creando cuenta..." : "Crear cuenta"}
        </Button>
        <p className="text-xs text-muted-foreground">
          Al crear tu cuenta aceptas los{" "}
          <Link href="/terminos" className="underline underline-offset-4">Términos de uso</Link> y la{" "}
          <Link href="/privacidad" className="underline underline-offset-4">Política de privacidad</Link>.
        </p>
      </form>
      <AuthSwitch question="¿Ya tienes cuenta?" href="/login" label="Inicia sesión" />
    </>
  );
}
