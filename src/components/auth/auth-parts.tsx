import Link from "next/link";
import { cn } from "@/lib/utils";

/** Título del formulario de auth: display condensado, una sola línea de apoyo. */
export function AuthHeading({ title, lead }: { title: string; lead?: React.ReactNode }) {
  return (
    <div className="mb-8">
      <h1 className="font-display text-5xl sm:text-6xl">{title}</h1>
      {lead && <p className="mt-3 text-[15px] text-muted-foreground">{lead}</p>}
    </div>
  );
}

/** Error del formulario: anunciado a lectores de pantalla, con la salida al lado. */
export function AuthError({ children, id }: { children: React.ReactNode; id?: string }) {
  return (
    <div
      id={id}
      role="alert"
      className="border border-destructive bg-card px-3 py-3 text-sm leading-snug text-foreground"
    >
      {children}
    </div>
  );
}

export function AuthNotice({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" className="bg-tone-1 px-3 py-3 text-sm leading-snug text-foreground">
      {children}
    </div>
  );
}

export function AuthSwitch({
  question,
  href,
  label,
  className,
}: {
  question: string;
  href: string;
  label: string;
  className?: string;
}) {
  return (
    <p className={cn("mt-8 border-t border-border pt-6 text-sm text-muted-foreground", className)}>
      {question}{" "}
      <Link href={href} className="font-semibold text-foreground underline">
        {label}
      </Link>
    </p>
  );
}

type Recovery = "reset" | "login" | "register" | "forgot";

export interface FriendlyAuthError {
  message: string;
  recovery?: Recovery;
}

/** Traduce los errores de Supabase Auth a un mensaje en español con su salida. */
export function friendlyAuthError(raw: string): FriendlyAuthError {
  const m = raw.toLowerCase();
  if (m.includes("invalid login credentials")) {
    return {
      message: "El email o la contraseña no coinciden. Revisa ambos o crea una contraseña nueva.",
      recovery: "forgot",
    };
  }
  if (m.includes("email not confirmed")) {
    return {
      message: "Aún no has confirmado tu email. Abre el enlace que te enviamos al registrarte.",
    };
  }
  if (m.includes("already registered") || m.includes("already been registered")) {
    return {
      message: "Ya existe una cuenta con este email.",
      recovery: "login",
    };
  }
  if (m.includes("rate limit") || m.includes("too many") || m.includes("security purposes")) {
    return { message: "Demasiados intentos seguidos. Espera un minuto y vuelve a intentarlo." };
  }
  if (m.includes("password should be") || m.includes("weak password")) {
    return { message: "La contraseña es muy débil. Usa al menos 8 caracteres combinando letras y números." };
  }
  if (m.includes("same password") || m.includes("different from the old")) {
    return { message: "La nueva contraseña debe ser distinta de la anterior." };
  }
  if (m.includes("invalid email") || m.includes("unable to validate email")) {
    return { message: "Ese email no parece válido. Revisa que esté bien escrito." };
  }
  if (m.includes("fetch") || m.includes("network")) {
    return { message: "No pudimos conectar. Revisa tu conexión y vuelve a intentarlo." };
  }
  return { message: raw };
}

const recoveryLinks: Record<Recovery, { href: string; label: string }> = {
  forgot: { href: "/forgot-password", label: "Restablecer contraseña" },
  reset: { href: "/forgot-password", label: "Pedir un enlace nuevo" },
  login: { href: "/login", label: "Iniciar sesión" },
  register: { href: "/register", label: "Crear cuenta" },
};

export function AuthErrorMessage({ error, id }: { error: FriendlyAuthError; id?: string }) {
  const link = error.recovery ? recoveryLinks[error.recovery] : null;
  return (
    <AuthError id={id}>
      <p>{error.message}</p>
      {link && (
        <Link href={link.href} className="mt-2 inline-block font-semibold underline">
          {link.label}
        </Link>
      )}
    </AuthError>
  );
}
