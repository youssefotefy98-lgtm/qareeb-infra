import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // the service list lives on the home page; pages of services we no longer offer lead there too
  redirects: async () => ["", "/blood-test-at-home", "/mother-newborn", "/vital-signs"].map((s) => ({ source: `/services${s}`, destination: "/#services", permanent: false })),
};

export default nextConfig;
