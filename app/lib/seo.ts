import type { Metadata } from "next";
import { BRAND, SITE_URL } from "@/lib/site";

export const OG_IMAGE = { url: "/og.png", width: 1200, height: 630, alt: `${BRAND.ar}: ${BRAND.tagline}` };

/** Title, description, canonical address and share card for one public page */
export function pageMeta({ title, description, path, type = "website" }: { title: string; description: string; path: string; type?: "website" | "article" }): Metadata {
  const url = `${SITE_URL}${path}`;
  return {
    title: { absolute: title.includes(BRAND.ar) ? title : `${title} | ${BRAND.ar}` },
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type, locale: "ar_EG", siteName: BRAND.ar, images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [OG_IMAGE.url] },
  };
}

type QA = { q: string; a: string };
const ORG_ID = `${SITE_URL}/#org`;
export const CITIES = [{ "@type": "City", name: "القاهرة" }, { "@type": "City", name: "الجيزة" }];
export const provider = { "@type": "MedicalBusiness", "@id": ORG_ID, name: BRAND.ar, url: SITE_URL };

export const orgLd = (whatsapp: string | null, services: { name: string; url: string }[]) => ({
  "@context": "https://schema.org", "@type": "MedicalBusiness", "@id": ORG_ID,
  name: BRAND.ar, alternateName: BRAND.en, url: SITE_URL, logo: `${SITE_URL}/icons/customer-any-512.png`, image: `${SITE_URL}/og.png`,
  description: "تمريض منزلي في القاهرة والجيزة: حقن ومحاليل، غيار جروح، كانيولا وقسطرة، مساعد تمريض، رعاية مسنين، وشيفتات تمريض ورعاية مركزة في البيت.",
  currenciesAccepted: "EGP", paymentAccepted: "InstaPay, Mobile wallet, Cash", areaServed: CITIES,
  ...(whatsapp ? { telephone: whatsapp } : {}),
  hasOfferCatalog: { "@type": "OfferCatalog", name: "خدمات التمريض المنزلي",
    itemListElement: services.map((s) => ({ "@type": "Offer", itemOffered: { "@type": "Service", name: s.name, url: s.url } })) },
});
export const siteLd = { "@context": "https://schema.org", "@type": "WebSite", "@id": `${SITE_URL}/#site`, name: BRAND.ar, alternateName: BRAND.en, url: SITE_URL, inLanguage: "ar-EG", publisher: { "@id": ORG_ID } };
export const faqLd = (list: QA[]) => ({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: list.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) });
export const crumbsLd = (items: { name: string; path: string }[]) => ({ "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: [{ name: BRAND.ar, path: "/" }, ...items].map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x.name, item: `${SITE_URL}${x.path}` })) });
