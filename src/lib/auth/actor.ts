import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/db/client";
import { withRls, type RlsContext, type Tx, type VerifiedClaims } from "@/db/rls";
import type { Locale } from "@/i18n/config";
import { isPermission, type Permission } from "@/modules/permissions/catalogue";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { decideStaffAccess } from "./gate";

export const ORG_COOKIE = "alwasl_org";

export interface Membership {
  organizationId: string;
  organizationSlug: string;
  displayNameEn: string;
  displayNameAr: string;
  roleKey: string;
  roleNameEn: string;
  roleNameAr: string;
  isStaff: boolean;
  isDemo: boolean;
  /** D-054: DEMO organization that does not require MFA. */
  mfaExempt: boolean;
}

export interface StaffActor {
  claims: VerifiedClaims;
  userId: string;
  email: string | undefined;
  organization: Membership;
  memberships: Membership[];
  permissions: ReadonlySet<Permission>;
  requestId: string;
}

/**
 * Verified claims for this request (signature checked by Supabase getClaims).
 * Per-request memoised with React cache(); NOT cached across requests, so a
 * suspended member loses access on their next request.
 */
export const getVerifiedClaims = cache(async (): Promise<VerifiedClaims | null> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims) return null;
  const c = data.claims;
  const aal: string = c.aal;
  if (typeof c.sub !== "string" || (aal !== "aal1" && aal !== "aal2")) return null;
  return { sub: c.sub, aal, email: c.email, session_id: c.session_id };
});

export const getRequestId = cache(async () => (await headers()).get("x-request-id") ?? randomUUID());

export async function rlsContext(claims: VerifiedClaims, auditReason?: string): Promise<RlsContext> {
  return { claims, requestId: await getRequestId(), auditReason };
}

/** Run request-scoped DB work as the current user under RLS. */
export async function asCurrentUser<T>(claims: VerifiedClaims, fn: (tx: Tx) => Promise<T>, auditReason?: string) {
  return withRls(getDb(), await rlsContext(claims, auditReason), fn);
}

export const getMemberships = cache(async (claims: VerifiedClaims): Promise<Membership[]> => {
  const rows = await asCurrentUser(claims, (tx) => tx.execute(sql`select * from app.my_memberships()`));
  return (rows as unknown as Record<string, unknown>[]).map((r) => ({
    organizationId: String(r.organization_id),
    organizationSlug: String(r.organization_slug),
    displayNameEn: String(r.display_name_en),
    displayNameAr: String(r.display_name_ar),
    roleKey: String(r.role_key),
    roleNameEn: String(r.role_name_en),
    roleNameAr: String(r.role_name_ar),
    isStaff: Boolean(r.is_staff),
    isDemo: Boolean(r.is_demo),
    mfaExempt: Boolean(r.mfa_exempt),
  }));
});

async function hasVerifiedTotp(): Promise<boolean> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return data?.nextLevel === "aal2";
}

export type StaffResolution =
  | { kind: "sign-in" | "mfa-enroll" | "mfa-verify" | "no-access" }
  | { kind: "ok"; actor: StaffActor };

/**
 * Resolve the staff actor without side effects (no redirects). Used by pages via
 * requireStaff() and by REST route handlers via src/lib/api/auth.ts.
 */
export const resolveStaff = cache(async (): Promise<StaffResolution> => {
  const claims = await getVerifiedClaims();
  const memberships = claims ? await getMemberships(claims) : [];
  const decision = decideStaffAccess({
    claims,
    memberships,
    hasVerifiedFactor: claims && claims.aal !== "aal2" ? await hasVerifiedTotp() : false,
    requestedOrganizationId: (await cookies()).get(ORG_COOKIE)?.value ?? null,
  });
  if (decision.kind !== "ok") return { kind: decision.kind };

  const organization = memberships.find((m) => m.organizationId === decision.organizationId)!;
  const rows = await asCurrentUser(claims!, (tx) =>
    tx.execute(sql`select app.my_permissions(${decision.organizationId}::uuid) as p`),
  );
  const permissions = new Set((rows as unknown as { p: string }[]).map((r) => r.p).filter(isPermission));
  return {
    kind: "ok",
    actor: {
      claims: claims!,
      userId: claims!.sub,
      email: claims!.email,
      organization,
      memberships,
      permissions,
      requestId: await getRequestId(),
    },
  };
});

/**
 * Resolve the staff actor or redirect to the right step. Every dashboard page
 * calls this (layouts alone are not a security boundary in the App Router).
 */
export const requireStaff = cache(async (locale: Locale): Promise<StaffActor> => {
  const r = await resolveStaff();
  switch (r.kind) {
    case "sign-in":
      redirect(`/${locale}/sign-in`);
    case "mfa-enroll":
    case "mfa-verify":
      redirect(`/${locale}/mfa`);
    case "no-access": {
      // Game organizers are members without staff access: send them to their portal (D-051).
      const claims = await getVerifiedClaims();
      const memberships = claims ? await getMemberships(claims) : [];
      if (memberships.some((m) => m.roleKey === "organizer")) redirect(`/${locale}/organizer`);
      // Customers (D-064) — and signed-in people without any membership while the customer portal is open — go to it.
      if (claims && (memberships.some((m) => m.roleKey === "customer") || memberships.length === 0)) {
        const open = (await asCurrentUser(claims, (tx) => tx.execute(sql`select 1 from app.portal_status() limit 1`))) as unknown as unknown[];
        if (open.length > 0) redirect(`/${locale}/account`);
      }
      redirect(`/${locale}/no-access`);
    }
    case "ok":
      return r.actor;
  }
});

/** Application-layer authorization (first gate; RLS is the second). */
export function can(actor: StaffActor, permission: Permission): boolean {
  return actor.permissions.has(permission);
}

export async function authorize(locale: Locale, permission: Permission): Promise<StaffActor> {
  const actor = await requireStaff(locale);
  // Not `forbidden()`: that API is still experimental in Next 16 (authInterrupts).
  if (!can(actor, permission)) redirect(`/${locale}/app/forbidden`);
  return actor;
}
