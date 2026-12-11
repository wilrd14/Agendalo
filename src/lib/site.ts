/** Origen canónico del sitio (sin barra final). En producción: https://agendalo.dev */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://agendalo.dev").replace(/\/+$/, "");
export const SITE_NAME = "Agendalo";
export const SITE_DESCRIPTION =
  "Tus clientes reservan y pagan solos desde tu enlace. Citas, horarios, empleados y pagos en un solo lugar, hecho en República Dominicana.";
