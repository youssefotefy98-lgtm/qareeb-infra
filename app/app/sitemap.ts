import type { MetadataRoute } from "next";
import { SERVICE_PAGES } from "@/lib/services-content";
import { SITE_URL } from "@/lib/site";
import { AREAS } from "@/lib/areas";
import { GUIDES } from "@/lib/guides";

// lastModified only where a real date is known: search engines stop trusting a date that is always "now"
export default function sitemap(): MetadataRoute.Sitemap {
  const paths = ["/", "/book", "/packages", "/after-hospital", "/abroad", "/standards", "/guides", "/join",
    ...SERVICE_PAGES.map((p) => `/services/${p.slug}`), ...AREAS.map((a) => `/areas/${a.slug}`), "/terms", "/privacy"];
  return [
    ...paths.map((p) => ({ url: `${SITE_URL}${p}` })),
    ...GUIDES.map((g) => ({ url: `${SITE_URL}/guides/${g.slug}`, lastModified: g.updated })),
  ];
}
