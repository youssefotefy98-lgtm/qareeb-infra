import type { NextConfig } from "next";

// The browser may load and send data only to us and to our database address. If a hostile script ever got into a page,
// it could not send what it reads anywhere else, and no other site can show our pages inside its own.
const api = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const dev = process.env.NODE_ENV !== "production";
const policy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${api}`,
  "font-src 'self' data:",
  `connect-src 'self' ${api} ${api.replace(/^http/, "ws")}`,
  "worker-src 'self'", "manifest-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");
const securityHeaders = [
  { key: "Content-Security-Policy", value: policy },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "geolocation=(self), camera=(self), microphone=(), payment=(), usb=()" },
];

const nextConfig: NextConfig = {
  headers: async () => [
    { source: "/:path*", headers: securityHeaders },
    // follow-up links carry the family's key in the address: never pass it on
    { source: "/:page(t|join|pharmacy)/:token", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
  ],
  output: "standalone",
  poweredByHeader: false,
  // Page metadata always goes in <head>, never streamed into <body>: Chrome ignores an app manifest found in the body,
  // and then the three apps cannot be installed
  htmlLimitedBots: /.*/,
  // the service list lives on the home page; pages of services we no longer offer lead there too
  redirects: async () => ["", "/en"].flatMap((l) => ["", "/blood-test-at-home", "/mother-newborn", "/vital-signs"].map((s) => ({ source: `${l}/services${s}`, destination: `${l || "/"}#services`, permanent: false }))),
};

export default nextConfig;
