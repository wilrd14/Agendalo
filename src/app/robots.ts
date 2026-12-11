import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// Lo privado (panel, API, flujos de pago y cancelación) no se rastrea.
const PRIVATE = [
  "/api/", "/auth/", "/overview", "/appointments", "/calendar", "/clients", "/services",
  "/employees", "/payments", "/billing", "/settings", "/onboarding", "/history",
  "/cancelar/", "/paypal-return", "/paypal-cancel", "/login", "/forgot-password",
  "/reset-password", "/verify-email",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: PRIVATE }],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
