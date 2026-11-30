import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { asCurrentUser, getMemberships, getVerifiedClaims, ORG_COOKIE, type Membership } from "@/lib/auth/actor";
import type { VerifiedClaims } from "@/db/rls";
import type { Tx } from "@/db/rls";

export interface OrganizerActor { claims: VerifiedClaims; userId: string; organization: Membership }

/**
 * Game-organizer portal gate (D-051). Organizers are NON-staff members: no dashboard, no bookings, no prices — the
 * database grants them only organizer.portal (own requests, own games, own players). Staff are sent to /app.
 */
export const requireOrganizer = cache(async (locale: string): Promise<OrganizerActor> => {
  const claims = await getVerifiedClaims();
  if (!claims) redirect(`/${locale}/sign-in`);
  // Organizers must verify with an authenticator app like staff (D-053); the database enforces the same rule.
  if (claims.aal !== "aal2") redirect(`/${locale}/mfa`);
  const memberships = await getMemberships(claims);
  const organizer = memberships.filter((m) => m.roleKey === "organizer");
  if (organizer.length === 0) redirect(memberships.some((m) => m.isStaff) ? `/${locale}/app` : `/${locale}/no-access`);
  const requested = (await cookies()).get(ORG_COOKIE)?.value;
  const organization = organizer.find((m) => m.organizationId === requested) ?? organizer[0]!;
  return { claims, userId: claims.sub, organization };
});

export const asOrganizer = <T>(o: OrganizerActor, fn: (tx: Tx) => Promise<T>) => asCurrentUser(o.claims, fn);
