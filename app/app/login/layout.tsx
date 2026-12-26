import { headers } from "next/headers";
import type { Metadata, Viewport } from "next";
import { BRAND } from "@/lib/site";

// /nurse/login and /admin/login show this same page; it carries the manifest of the app it was opened from,
// so "add to home screen" on the sign-in page installs the right app
const APPS = {
  nurse: { manifest: "/nurse.webmanifest", icon: "nurse", title: `${BRAND.ar} ممرض`, color: "#064E43" },
  admin: { manifest: "/admin.webmanifest", icon: "admin", title: `إدارة ${BRAND.ar}`, color: "#0A3A32" },
} as const;

async function app() {
  const h = (await headers()).get("x-qareeb-app");
  return h === "nurse" || h === "admin" ? APPS[h] : null;
}

export async function generateMetadata(): Promise<Metadata> {
  const a = await app();
  return {
    title: `دخول فريق ${BRAND.ar}`, robots: { index: false, follow: false },
    ...(a ? { manifest: a.manifest, icons: { icon: `/icons/${a.icon}-any-192.png`, apple: `/icons/${a.icon}-apple-180.png` },
              appleWebApp: { capable: true, title: a.title, statusBarStyle: "default" } } : {}),
  };
}

export async function generateViewport(): Promise<Viewport> {
  return { themeColor: (await app())?.color || "#0B7A6B" };
}

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
