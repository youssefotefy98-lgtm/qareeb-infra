import type { Metadata, Viewport } from "next";
import "@fontsource-variable/alexandria";
import "./globals.css";

export const metadata: Metadata = {
  title: "قريب",
  description: "قريب للتمريض المنزلي",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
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
