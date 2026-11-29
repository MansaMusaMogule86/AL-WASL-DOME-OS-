import { locale as rootLocale } from "next/root-params";
import type { ReactNode } from "react";
import { AppShell } from "@/components/dashboard/app-shell";
import { visibleNav } from "@/components/dashboard/nav";
import { isLocale } from "@/i18n/config";
import { can, requireStaff } from "@/lib/auth/actor";
import { listAcademySummaries } from "@/modules/academies/server/queries";

/**
 * Staff shell. requireStaff() here redirects unauthenticated / non-MFA users,
 * but layouts are not a security boundary in the App Router — every page and
 * Server Action authorizes again (requireStaff/authorize are memoised per request).
 */
export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await requireStaff(locale);
  const org = actor.organization;
  const academies = can(actor, "academies.read") ? await listAcademySummaries(actor, 50) : [];
  return (
    <AppShell
      locale={locale}
      nav={visibleNav(actor.permissions)}
      academies={academies}
      organizationName={locale === "ar" ? org.displayNameAr : org.displayNameEn}
      roleName={locale === "ar" ? org.roleNameAr : org.roleNameEn}
      userLabel={actor.email ?? ""}
      isDemo={org.isDemo}
    >
      {children}
    </AppShell>
  );
}
