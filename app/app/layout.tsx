import type { Metadata, Viewport } from "next";
import "@fontsource-variable/alexandria";
import "./globals.css";
import "./site.css";
import { BRAND, SITE_URL } from "@/lib/site";
import { OG_IMAGE } from "@/lib/seo";
import { CATCH_INSTALL } from "@/lib/install";
import { SITE } from "@/lib/en";
import { dirOf } from "@/lib/i18n";
import { getLang, getT } from "@/lib/i18n-server";
import I18n from "@/components/I18n";
import KeepFresh from "@/components/KeepFresh";
import NoteOrigin from "@/components/customer/NoteOrigin";

export async function generateMetadata(): Promise<Metadata> {
  const { t, lang } = await getT();
  const name = BRAND[lang];
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: t("{brand} | تمريض منزلي بممرضين مرخصين"), template: "%s" },
    description: t("رعاية تمريضية في البيت بممرضين مرخصين: حقن ومحاليل، غيار جروح، كانيولا وقسطرة، مساعد تمريض، ورعاية مسنين ورعاية مركزة في البيت. القاهرة والجيزة."),
    openGraph: { siteName: name, locale: lang === "en" ? "en_US" : "ar_EG", type: "website", images: [OG_IMAGE] },
    formatDetection: { telephone: false },
    icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/icons/customer-any-192.png", sizes: "192x192" }], apple: "/icons/customer-apple-180.png" },
    manifest: "/manifest.webmanifest",
    appleWebApp: { capable: true, title: name, statusBarStyle: "default" },
  };
}

export const viewport: Viewport = { themeColor: "#11566A" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  return (
    <html lang={lang} dir={dirOf(lang)}>
      <body><script dangerouslySetInnerHTML={{ __html: CATCH_INSTALL }} /><I18n lang={lang} dict={lang === "en" ? SITE : undefined}>{children}</I18n><KeepFresh /><NoteOrigin /></body>
    </html>
  );
}
