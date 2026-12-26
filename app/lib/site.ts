/**
 * Name and public addresses, in one place.
 * New name: change BRAND. New domain: set the SITE_URL, NURSE_URL and ADMIN_URL repository variables
 * (they reach the build as NEXT_PUBLIC_*). While NURSE_URL and ADMIN_URL are empty, all three sites share SITE_URL.
 * The share image (public/og.png) has the name drawn in it: run scripts/og-image.py after changing it.
 */
const clean = (u: string | undefined) => (u || "").trim().replace(/\/+$/, "");
export const SITE_URL = clean(process.env.NEXT_PUBLIC_SITE_URL) || "https://qareeb-admin.youssefotefy.cloud";
export const NURSE_URL = clean(process.env.NEXT_PUBLIC_NURSE_URL) || SITE_URL;
export const ADMIN_URL = clean(process.env.NEXT_PUBLIC_ADMIN_URL) || SITE_URL;
export const BRAND = { ar: "قريب", en: "Qareeb", tagline: "رعاية تمريضية في بيتك" };
export const SITE_NAME = BRAND.ar;
