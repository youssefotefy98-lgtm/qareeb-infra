/**
 * Name and public address of the customer site, in one place.
 * New name: change BRAND. New domain: set the SITE_URL repository variable (it reaches the build as NEXT_PUBLIC_SITE_URL).
 * The share image (public/og.png) has the name drawn in it: run scripts/og-image.py after changing it.
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://qareeb-admin.youssefotefy.cloud").replace(/\/$/, "");
export const BRAND = { ar: "قريب", en: "Qareeb", tagline: "رعاية تمريضية في بيتك" };
export const SITE_NAME = BRAND.ar;
