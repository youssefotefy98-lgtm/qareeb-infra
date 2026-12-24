import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // Page metadata always goes in <head>, never streamed into <body>: Chrome ignores an app manifest found in the body,
  // and then the three apps cannot be installed
  htmlLimitedBots: /.*/,
  // the service list lives on the home page; pages of services we no longer offer lead there too
  redirects: async () => ["", "/blood-test-at-home", "/mother-newborn", "/vital-signs"].map((s) => ({ source: `/services${s}`, destination: "/#services", permanent: false })),
};

export default nextConfig;
