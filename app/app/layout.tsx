import type { Metadata, Viewport } from "next";
import "@fontsource-variable/alexandria";
import "./globals.css";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "قريب | تمريض منزلي بممرضين مرخصين", template: "%s" },
  description: "رعاية تمريضية في البيت بممرضين مرخصين: حقن ومحاليل، غيار جروح، كانيولا وقسطرة، مساعد تمريض، ورعاية مسنين ورعاية مركزة في البيت. القاهرة والجيزة.",
  openGraph: { siteName: "قريب", locale: "ar_EG", type: "website", images: ["/icon.svg"] },
  formatDetection: { telephone: false },
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/icons/customer-any-192.png", sizes: "192x192" }], apple: "/icons/customer-apple-180.png" },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "قريب", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#087F6B" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
