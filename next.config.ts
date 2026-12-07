import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Playwright reaches the dev server through 127.0.0.1; explicitly allow its
  // origin so Next.js serves the client chunks needed for auth-state hydration.
  allowedDevOrigins: ["127.0.0.1"],
};

export default nextConfig;
