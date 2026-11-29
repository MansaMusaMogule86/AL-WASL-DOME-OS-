/** Public site origin for absolute metadata URLs (Open Graph). Optional; defaults to local development. */
export function siteUrl(): URL {
  try {
    return new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000");
  } catch {
    return new URL("http://localhost:3000");
  }
}

export const OG_IMAGE = { url: "/branding/og-image.png", width: 1200, height: 630, alt: "Al Wasl Dome" } as const;
