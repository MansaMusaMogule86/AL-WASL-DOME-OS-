import { redirect } from "next/navigation";
import { locale as rootLocale } from "next/root-params";
import { isLocale } from "@/i18n/config";
import { requireStaff } from "@/lib/auth/actor";

/**
 * No public landing page (CLAUDE.md "Entry & branding"): Al Wasl Dome OS is a private CRM.
 * `/{locale}` only routes — requireStaff() sends visitors to sign-in, MFA enrolment/verification or
 * no-access as needed, and fully authenticated staff fall through to the dashboard. None of those
 * targets redirects back here, so there is no loop.
 */
export default async function EntryPage() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  await requireStaff(locale);
  redirect(`/${locale}/app`);
}
