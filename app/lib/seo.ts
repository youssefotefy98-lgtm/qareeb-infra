import type { Metadata } from "next";
import { langHref, type Lang, type Vars } from "@/lib/i18n";
import { getT } from "@/lib/i18n-server";
import { BRAND, SITE_URL } from "@/lib/site";

export const OG_IMAGE = { url: "/og.png", width: 1200, height: 630, alt: `${BRAND.ar}: ${BRAND.tagline}` };

const address = (path: string, lang: Lang) => `${SITE_URL}${langHref(path, lang) || "/"}`;

/** Title, description, canonical address and share card for one public page, in the visitor's language. Texts are written in Arabic. */
export async function pageMeta({ title, description, path, type = "website", vars }: { title: string; description: string; path: string; type?: "website" | "article"; vars?: Vars }): Promise<Metadata> {
  const { t, lang } = await getT();
  const name = BRAND[lang], url = address(path, lang), head = t(title, vars), text = t(description, vars);
  return {
    title: { absolute: head.includes(name) ? head : `${head} | ${name}` },
    description: text,
    alternates: { canonical: url, languages: { ar: address(path, "ar"), en: address(path, "en"), "x-default": address(path, "ar") } },
    openGraph: { title: head, description: text, url, type, locale: lang === "en" ? "en_US" : "ar_EG", siteName: name, images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", title: head, description: text, images: [OG_IMAGE.url] },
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
