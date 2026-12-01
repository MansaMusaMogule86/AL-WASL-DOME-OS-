/**
 * Pure staff-access decision (AC5). Framework-free so it is unit-tested
 * exhaustively; the database enforces the same rule independently
 * (is_member / has_permission require aal2 for staff roles).
 *
 * D-054: a DEMO organization explicitly marked mfa_exempt (the database refuses the flag on real organizations) does
 * not require MFA, so a demo login can be shared with prospects. At aal1 the user can only enter such an organization.
 */
export type AccessDecision =
  | { kind: "sign-in" }
  | { kind: "mfa-enroll" }
  | { kind: "mfa-verify" }
  | { kind: "no-access" }
  | { kind: "ok"; organizationId: string };

export interface GateInput {
  /** Verified claims, or null when there is no valid session. */
  claims: { sub: string; aal: "aal1" | "aal2" } | null;
  /** Memberships visible at aal1 (app.my_memberships()). */
  memberships: ReadonlyArray<{ organizationId: string; isStaff: boolean; mfaExempt?: boolean }>;
  /** True when the user has at least one VERIFIED TOTP factor. */
  hasVerifiedFactor: boolean;
  /** Organization requested via cookie / URL, if any. */
  requestedOrganizationId?: string | null;
}

export function decideStaffAccess(input: GateInput): AccessDecision {
  if (!input.claims) return { kind: "sign-in" };
  const staff = input.memberships.filter((m) => m.isStaff);
  if (staff.length === 0) return { kind: "no-access" };
  const requested = staff.find((m) => m.organizationId === input.requestedOrganizationId);
  if (input.claims.aal !== "aal2") {
    const demo = staff.filter((m) => m.mfaExempt === true);
    const wantsReal = requested !== undefined && requested.mfaExempt !== true;
    if (demo.length > 0 && !wantsReal) {
      return { kind: "ok", organizationId: (requested ?? demo[0]!).organizationId };
    }
    return input.hasVerifiedFactor ? { kind: "mfa-verify" } : { kind: "mfa-enroll" };
  }
  return { kind: "ok", organizationId: (requested ?? staff[0]!).organizationId };
}

/**
 * Only same-origin, locale-prefixed dashboard or invitation paths may be used
 * as post-login redirects (open-redirect protection).
 */
export function safeNextPath(next: string | null | undefined, locale: string): string {
  const fallback = `/${locale}/app`;
  if (!next || typeof next !== "string") return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  if (/[\u0000-\u001f]/.test(next)) return fallback;
  if (!/^\/(en|ar)\/(app(\/|$|\?)|account(\/[a-z]+)?$|invite\/[A-Za-z0-9_-]{32,128}$)/.test(next)) return fallback;
  return next;
}
