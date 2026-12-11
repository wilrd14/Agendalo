import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Crea tu cuenta",
  description: "Prueba Agendalo 14 días: tu enlace de reservas y cobros en línea listo hoy.",
  alternates: { canonical: "/register" },
};

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return children;
}
