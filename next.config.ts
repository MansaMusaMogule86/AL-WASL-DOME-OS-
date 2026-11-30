import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // D-025: nonce-based CSP requires per-request rendering, which is
  // incompatible with Cache Components' prerendered static shell. Revisit for
  // the public site in Phase 05.
  cacheComponents: false,
  poweredByHeader: false,
  reactStrictMode: true,
  typedRoutes: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  experimental: {
    // Vercel restores .next/cache between deployments; with the Turbopack build cache on, a deployment shipped the
    // previous build's Tailwind CSS (new classes and token changes missing, 2026-11-30). Always build CSS fresh.
    turbopackFileSystemCacheForBuild: false,
  },
  // Database driver and server-only libraries stay out of client bundles.
  serverExternalPackages: ["postgres"],
};

export default withNextIntl(nextConfig);
