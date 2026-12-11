import type { MetadataRoute } from "next";
import { createServiceClient } from "@/lib/supabase/server";
import { SITE_URL } from "@/lib/site";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const fixed: MetadataRoute.Sitemap = [
    { url: SITE_URL, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/register`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/terminos`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/privacidad`, changeFrequency: "yearly", priority: 0.3 },
  ];

  // Páginas públicas de cada negocio, solo si ya tiene al menos un servicio activo.
  try {
    const { data } = await createServiceClient()
      .from("businesses")
      .select("slug, updated_at, services!inner(id)")
      .eq("services.is_active", true)
      .limit(5000);
    const seen = new Set<string>();
    const businesses: MetadataRoute.Sitemap = [];
    for (const b of data ?? []) {
      if (seen.has(b.slug)) continue;
      seen.add(b.slug);
      businesses.push({
        url: `${SITE_URL}/${b.slug}`,
        lastModified: b.updated_at ?? undefined,
        changeFrequency: "weekly",
        priority: 0.6,
      });
    }
    return [...fixed, ...businesses];
  } catch {
    return fixed;
  }
}
