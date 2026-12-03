import { AuthHeading } from "@/components/auth/auth-parts";
import Link from "next/link";

export default function VerifyEmailPage() {
  return (
    <>
      <AuthHeading title="Confirma tu correo" />
      <p className="text-sm text-muted-foreground">
        Abre el enlace que te enviamos al registrarte. Si ya confirmaste tu cuenta en otra ventana o dispositivo, puedes iniciar sesión.
      </p>
      <Link href="/login" className="text-sm font-semibold underline">Ir a iniciar sesión</Link>
    </>
  );
}
