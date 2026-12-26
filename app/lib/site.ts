/**
 * Name and public addresses, in one place.
 * New name: change BRAND, then run scripts/brand.py, which redraws the logos, app icons, share image and app names. New domain: set the SITE_URL, NURSE_URL and ADMIN_URL repository variables
 * (they reach the build as NEXT_PUBLIC_*). While NURSE_URL and ADMIN_URL are empty, all three sites share SITE_URL.
 * WhatsApp messages sent by n8n and the marketing drafts in the database carry the name in their own text.
 */
const clean = (u: string | undefined) => (u || "").trim().replace(/\/+$/, "");
export const SITE_URL = clean(process.env.NEXT_PUBLIC_SITE_URL) || "https://qareeb-admin.youssefotefy.cloud";
export const NURSE_URL = clean(process.env.NEXT_PUBLIC_NURSE_URL) || SITE_URL;
export const ADMIN_URL = clean(process.env.NEXT_PUBLIC_ADMIN_URL) || SITE_URL;
export const BRAND = { ar: "رفيق هوم كير", short: "رفيق", en: "Rafiq Home Care", descriptor: "رعاية صحية منزلية", tagline: "رعاية تمريضية في بيتك", slogan: "رفيقك في الرعاية" };
export const SITE_NAME = BRAND.ar;
