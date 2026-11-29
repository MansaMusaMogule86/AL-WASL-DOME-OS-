/**
 * Centralized academy branding & logo registry.
 *
 * Logos are matched strictly by stable academy `slug` (never by mutable display name).
 * Unverified academies with unconfirmed identities (e.g. `shoot-shooting-academy-identity-unverified`)
 * intentionally do NOT match a verified brand slug and fall back to an initials placeholder.
 */

export type AcademyLogoMode = "default" | "custom" | "none";

export const ACADEMY_LOGO_BY_SLUG: Readonly<Record<string, string>> = {
  "abc-football-academy": "/branding/academies/abc-football-academy.png",
  "psg-academy-uae": "/branding/academies/psg-academy-uae.png",
  "pro-football-academy": "/branding/academies/pro-football-academy.png",
  "star-football-academy": "/branding/academies/star-football-academy.png",
  "ajax-uae-academy": "/branding/academies/ajax-academy-uae.png",
  "we-make-footballers": "/branding/academies/we-make-footballers.png",
  "super-storm-sports-academy": "/branding/academies/super-storm-sports-academy.png",
  "shoot-football-academy": "/branding/academies/shoot-football-academy.png",
};

/** Standardized pixel sizes across the CRM (aspect-ratio preserved via object-contain). */
export const ACADEMY_LOGO_SIZES = {
  calendar: 24,
  dropdown: 32,
  widget: 40,
  table: 44,
  card: 96,
  profile: 112,
} as const;

export type AcademyLogoSize = keyof typeof ACADEMY_LOGO_SIZES;

export interface AcademyLogoInput {
  id?: string;
  slug?: string | null;
  logoMode?: AcademyLogoMode | string | null;
  logoStoragePath?: string | null;
}

/** Whether a bundled static logo asset exists for the given stable slug. */
export function getDefaultAcademyLogoPath(slug: string | null | undefined): string | null {
  if (!slug) return null;
  return ACADEMY_LOGO_BY_SLUG[slug] ?? null;
}

/**
 * Resolve the image URL for an academy, or `null` when the initials placeholder should render.
 * - `none`: explicitly removed by staff -> always `null`.
 * - `custom`: uploaded private asset -> authenticated same-origin route with immutable cache key.
 * - `default` (default): bundled asset matched by stable `slug`, or `null` if none exists.
 */
export function resolveAcademyLogo(input: AcademyLogoInput): string | null {
  const mode = input.logoMode ?? "default";
  if (mode === "none") return null;
  if (mode === "custom" && input.id && input.logoStoragePath) {
    const version = input.logoStoragePath.slice(-16).replace(/[^a-zA-Z0-9._-]/g, "");
    return `/api/v1/academies/${encodeURIComponent(input.id)}/logo?v=${encodeURIComponent(version)}`;
  }
  return getDefaultAcademyLogoPath(input.slug);
}

/** Derive 1-2 uppercase initials from an academy name for the missing-logo placeholder. */
export function academyInitials(name: string): string {
  const initials = name
    .replace(/\(.*?\)/g, "")
    .split(/[\s/]+/)
    .filter((w) => /^[A-Za-z0-9]/.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return initials || "?";
}
