import "server-only";
import { sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { asCurrentUser, getVerifiedClaims, ORG_COOKIE } from "@/lib/auth/actor";
import type { Tx, VerifiedClaims } from "@/db/rls";

/** D-064: a signed-in customer of a portal-enabled venue. Customers are non-staff and need no MFA. */
export interface PortalVenue { organizationId: string; slug: string; nameEn: string; nameAr: string; joined: boolean; welcomeEn: string | null; welcomeAr: string | null }
export interface CustomerActor { claims: VerifiedClaims; userId: string; email: string | undefined; venue: PortalVenue }

export const portalVenues = cache(async (claims: VerifiedClaims): Promise<PortalVenue[]> => {
  const rows = (await asCurrentUser(claims, (tx) => tx.execute(sql`select * from app.portal_status()`))) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({ organizationId: String(r.organization_id), slug: String(r.slug), nameEn: String(r.name_en), nameAr: String(r.name_ar),
    joined: Boolean(r.joined), welcomeEn: (r.welcome_en as string | null) ?? null, welcomeAr: (r.welcome_ar as string | null) ?? null }));
});

async function pick(venues: PortalVenue[]) {
  const requested = (await cookies()).get(ORG_COOKIE)?.value;
  return venues.find((v) => v.organizationId === requested) ?? venues[0];
}

/** Signed-in user (any), for the join page. */
export const requirePortalUser = cache(async (locale: string) => {
  const claims = await getVerifiedClaims();
  if (!claims) redirect(`/${locale}/sign-in?next=/${locale}/account`);
  return { claims, venues: await portalVenues(claims) };
});

export const requireCustomer = cache(async (locale: string): Promise<CustomerActor> => {
  const { claims, venues } = await requirePortalUser(locale);
  const joined = venues.filter((v) => v.joined);
  if (joined.length === 0) redirect(`/${locale}/account/join`);
  const venue = (await pick(joined))!;
  return { claims, userId: claims.sub, email: claims.email, venue };
});

export const asCustomer = <T>(c: CustomerActor, fn: (tx: Tx) => Promise<T>) => asCurrentUser(c.claims, fn);
