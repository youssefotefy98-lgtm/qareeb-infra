import type { Metadata, Viewport } from "next";
import "@fontsource-variable/alexandria";
import "./globals.css";
import "./site.css";
import { BRAND, SITE_URL } from "@/lib/site";
import { OG_IMAGE } from "@/lib/seo";
import { CATCH_INSTALL } from "@/lib/install";
import KeepFresh from "@/components/KeepFresh";
import NoteOrigin from "@/components/customer/NoteOrigin";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${BRAND.ar} | تمريض منزلي بممرضين مرخصين`, template: "%s" },
  description: "رعاية تمريضية في البيت بممرضين مرخصين: حقن ومحاليل، غيار جروح، كانيولا وقسطرة، مساعد تمريض، ورعاية مسنين ورعاية مركزة في البيت. القاهرة والجيزة.",
  openGraph: { siteName: BRAND.ar, locale: "ar_EG", type: "website", images: [OG_IMAGE] },
  formatDetection: { telephone: false },
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/icons/customer-any-192.png", sizes: "192x192" }], apple: "/icons/customer-apple-180.png" },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: BRAND.ar, statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#0B7A6B" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body><script dangerouslySetInnerHTML={{ __html: CATCH_INSTALL }} />{children}<KeepFresh /><NoteOrigin /></body>
    </html>
  );
}
