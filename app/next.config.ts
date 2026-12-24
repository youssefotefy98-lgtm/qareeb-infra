import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // pages of services we no longer offer
  redirects: async () => ["blood-test-at-home", "mother-newborn", "vital-signs"].map((s) => ({ source: `/services/${s}`, destination: "/services", permanent: true })),
};

export default nextConfig;
