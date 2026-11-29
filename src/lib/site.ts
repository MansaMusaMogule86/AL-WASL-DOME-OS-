/** Public site origin for absolute metadata URLs (Open Graph / Twitter / icons). */
export function siteUrl(): URL {
  const configured =
    process.env.NEXT_PUBLIC_SITE_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "") ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "");

  try {
    return new URL(configured || "http://localhost:3000");
  } catch {
    return new URL("http://localhost:3000");
  }
}

/**
 * Branding asset assignments (single source; CLAUDE.md "Branding assets"). Public + auth pages show the OG artwork;
 * ONLY the authenticated dashboard hero uses the Dome interior photograph. Do not swap these.
 */
export const BRANDING = {
  landingArtwork: "/branding/og-image.png", // no public landing page exists: `/{locale}` redirects to sign-in
  authenticationArtwork: "/branding/og-image.png",
  socialPreview: "/branding/og-image.png",
  dashboardHero: "/branding/facilities/al-wasl-dome-interior.webp",
  logo: "/branding/al-wasl-logo.png",
} as const;

export const OG_IMAGE = {
  url: BRANDING.socialPreview,
  width: 1200,
  height: 630,
  alt: "Al Wasl Dome — Sports Management CRM",
} as const;

export const DOME_HERO_IMAGE = BRANDING.dashboardHero;
