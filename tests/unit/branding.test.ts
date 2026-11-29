/** Branding asset assignments (CLAUDE.md "Branding assets") — guards against the Dome photo creeping back onto public/auth pages. */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BRANDING, DOME_HERO_IMAGE, OG_IMAGE } from "@/lib/site";

const src = (p: string) => readFileSync(p, "utf8");
const PUBLIC_AND_AUTH = ["src/app/[locale]/page.tsx", "src/app/[locale]/(auth)/layout.tsx"];

describe("branding assets", () => {
  it("uses the fixed assignments", () => {
    expect(BRANDING).toEqual({
      landingArtwork: "/branding/og-image.png",
      authenticationArtwork: "/branding/og-image.png",
      socialPreview: "/branding/og-image.png",
      dashboardHero: "/branding/facilities/al-wasl-dome-interior.webp",
      logo: "/branding/al-wasl-logo.png",
    });
    expect(OG_IMAGE.url).toBe(BRANDING.socialPreview);
    expect(DOME_HERO_IMAGE).toBe(BRANDING.dashboardHero);
  });

  it("every asset exists under public/", () => {
    for (const url of Object.values(BRANDING)) expect(existsSync(`public${url}`), url).toBe(true);
  });

  it("public landing and auth layout render the OG artwork, never the Dome photo", () => {
    expect(src(PUBLIC_AND_AUTH[0]!)).toContain("BRANDING.landingArtwork");
    expect(src(PUBLIC_AND_AUTH[1]!)).toContain("BRANDING.authenticationArtwork");
    for (const f of PUBLIC_AND_AUTH) {
      expect(src(f), f).not.toMatch(/DOME_HERO_IMAGE|dashboardHero|al-wasl-dome-interior/);
    }
  });

  it("the dashboard hero keeps the Dome photo", () => {
    expect(src("src/components/dashboard/executive/DashboardHero.tsx")).toContain("src={DOME_HERO_IMAGE}");
  });
});
