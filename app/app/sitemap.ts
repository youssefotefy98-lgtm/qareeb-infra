import type { MetadataRoute } from "next";
import { SERVICE_PAGES } from "@/lib/services-content";
import { langHref } from "@/lib/i18n";
import { SITE_URL } from "@/lib/site";
import { AREAS } from "@/lib/areas";
import { GUIDES } from "@/lib/guides";

// lastModified only where a real date is known: search engines stop trusting a date that is always "now"
export default function sitemap(): MetadataRoute.Sitemap {
  const paths = ["/", "/book", "/packages", "/after-hospital", "/abroad", "/standards", "/guides", "/join",
    ...SERVICE_PAGES.map((p) => `/services/${p.slug}`), ...AREAS.map((a) => `/areas/${a.slug}`), "/terms", "/privacy"];
  const pages: { path: string; lastModified?: string }[] = [...paths.map((path) => ({ path })), ...GUIDES.map((g) => ({ path: `/guides/${g.slug}`, lastModified: g.updated }))];
  // every page once in Arabic and once at its English address
  return pages.flatMap(({ path, ...rest }) => (["ar", "en"] as const).map((lang) => ({ url: `${SITE_URL}${langHref(path, lang)}`, ...rest })));
}
