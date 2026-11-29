import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { ExecutiveDashboard } from "@/components/dashboard/executive/ExecutiveDashboard";
import { Alert, Panel } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { getExecutiveDashboardData } from "@/modules/dashboard/server/executive";

export async function generateMetadata() {
  return { title: (await getTranslations("overview"))("title") };
}

type Search = Record<string, string | string[] | undefined>;

export default async function OverviewPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "dashboard.access");
  const sp = await searchParams;
  const dateParam = Array.isArray(sp.date) ? sp.date[0] : sp.date;
  const rangeParam = Array.isArray(sp.range) ? sp.range[0] : sp.range;

  if (!can(actor, "bookings.read")) {
    const t = await getTranslations("overview");
    return (
      <Panel className="mx-auto max-w-3xl p-6">
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <Alert className="mt-4">{t("live.empty")}</Alert>
      </Panel>
    );
  }

  const data = await getExecutiveDashboardData(actor, { date: dateParam, range: rangeParam });

  return (
    <ExecutiveDashboard
      locale={locale}
      initialData={data}
      permissions={{
        canCreateBooking: can(actor, "bookings.create"),
        canModifyBooking: can(actor, "bookings.modify"),
        canCancelBooking: can(actor, "bookings.cancel"),
        canViewAcademies: can(actor, "academies.read"),
        canManageAcademies: can(actor, "academies.manage"),
        canViewAudit: can(actor, "audit.read"),
        isOwner: can(actor, "organization.ownership"),
      }}
    />
  );
}
