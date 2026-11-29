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

export const OG_IMAGE = {
  url: "/branding/og-image.png",
  width: 1200,
  height: 630,
  alt: "Al Wasl Dome — Sports Management CRM",
} as const;

export const DOME_HERO_IMAGE = "/branding/facilities/al-wasl-dome-interior.webp";
