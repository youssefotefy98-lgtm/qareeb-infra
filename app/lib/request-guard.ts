import { NextResponse } from "next/server";

/**
 * Management actions must come from our own page. The three sites are neighbours under one domain, so the browser
 * sends the sign-in cookie even when another of them (or any subdomain) makes the call: compare the page's address with ours.
 */
export function foreignPage(req: Request): NextResponse | null {
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  let host: string | null = null;
  try { host = origin ? new URL(origin).host : null; } catch { /* "null" or broken: refused below */ }
  const ours = origin ? host === req.headers.get("host") : site === "same-origin";
  return ours ? null : NextResponse.json({ error: "افتح الصفحة من لوحة الإدارة وجرّب تاني" }, { status: 403 });
}

const INTERNAL = /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|::ffff:|f[cd])/i;

/** The visitor's address as our proxy saw it. The left part of the header can be typed by the visitor, so read from the right. */
export function visitorIp(req: Request): string | null {
  const list = (req.headers.get("x-forwarded-for") || "").split(",").map((x) => x.trim()).filter(Boolean);
  return list.reverse().find((x) => !INTERNAL.test(x)) || null;
}
