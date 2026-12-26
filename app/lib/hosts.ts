import { ADMIN_URL, NURSE_URL, SITE_URL } from "./site.ts";

/**
 * Customer, nurse and management each have their own address. The browser keeps a sign-in per address, so a nurse
 * account and a management account open side by side no longer replace each other, and a refresh stays where it was.
 */
export type Site = "customer" | "nurse" | "admin";
export type Urls = Record<Site, string>;
export const URLS: Urls = { customer: SITE_URL, nurse: NURSE_URL, admin: ADMIN_URL };

const hostOf = (url: string) => url.replace(/^https?:\/\//, "").toLowerCase();
const under = (path: string, root: string) => path === root || path.startsWith(root + "/");

/** Three different addresses are set. With fewer, everything stays on one address as before. */
export const isSplit = (urls: Urls = URLS) => new Set(Object.values(urls).map(hostOf)).size === 3;

/** Which site an address serves; null for any other name (health check, n8n inside the server) */
export function siteOf(host: string | null, urls: Urls = URLS): Site | null {
  if (!isSplit(urls)) return null;
  const h = (host || "").toLowerCase();
  return (Object.keys(urls) as Site[]).find((s) => hostOf(urls[s]) === h) || null;
}

export type Move = { to: string } | "missing" | null;

/**
 * What to do with a page opened on one of the three addresses: null = show it here, { to } = it lives on another
 * address (old links keep working), "missing" = management pages do not exist outside the management address.
 */
export function place(host: string | null, path: string, search = "", urls: Urls = URLS): Move {
  const here = siteOf(host, urls);
  if (!here) return null;
  if (under(path, "/admin") || under(path, "/api/admin")) return here === "admin" ? null : "missing";
  if (under(path, "/api")) return null;
  if (under(path, "/nurse")) return here === "nurse" ? null : { to: urls.nurse + path + search };
  if (path === "/login") return here === "customer" ? { to: `${urls.nurse}/nurse/login` } : { to: `${urls[here]}/${here}/login` };
  if (here === "customer") return null;
  // the bare staff address opens the staff app; an old customer link or installed customer app carries a query
  if (path === "/" && !search) return { to: `${urls[here]}/${here}` };
  return { to: urls.customer + path + search };
}
