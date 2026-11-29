import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { AcademyName, OpsNotice, OpsStatus, fmtMinor, one, type Search } from "@/components/academies/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { Alert, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { CONTRACT_STATUSES, contractDisplay } from "@/modules/academies/operations";
import { getAcademySettings, listContracts } from "@/modules/academies/server/operations";
import { listAcademySummaries } from "@/modules/academies/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.academyContracts") };
}

export default async function ContractsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "academies.read");
  const t = await getTranslations("academyOps");
  const tn = await getTranslations("nav");
  const sp = await searchParams;
  const status = (CONTRACT_STATUSES as readonly string[]).includes(one(sp.status)) ? one(sp.status) : "";
  const academyId = /^[0-9a-f-]{36}$/i.test(one(sp.academy)) ? one(sp.academy) : "";
  const [contracts, academies, settings] = await Promise.all([
    listContracts(actor, { status: status || undefined, academyId: academyId || undefined }),
    listAcademySummaries(actor, 200),
    getAcademySettings(actor),
  ]);
  const today = businessDateOf(new Date());
  const canManage = can(actor, "academies.manage");
  const shown = contracts.map((c) => ({ c, d: contractDisplay(c, today, settings.renewalReminderDays) }));
  const renewals = shown.filter((x) => x.d.renewalDue);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title={tn("items.academyContracts")}
        subtitle={t("contracts.subtitle")}
        actions={
          canManage ? (
            <Link href={`/${locale}/app/academies/contracts/new`} className="inline-flex h-9 items-center rounded-control bg-brand px-4 text-sm font-semibold text-brand-foreground hover:bg-brand-hover">
              {t("contracts.new")}
            </Link>
          ) : null
        }
      />
      <OpsNotice sp={sp} />
      <Alert tone="info">{t("contracts.termsOnly")}</Alert>

      {renewals.length > 0 ? (
        <Panel className="grid gap-2 border-warning/40 p-4" aria-labelledby="renewals-h">
          <h2 id="renewals-h" className="text-sm font-semibold">{t("contracts.renewalsDue", { days: settings.renewalReminderDays })}</h2>
          <ul className="grid gap-1 text-sm">
            {renewals.map(({ c, d }) => (
              <li key={c.id}>
                <Link href={`/${locale}/app/academies/contracts/${c.id}`} className="hover:underline">
                  {c.academy.name} · <span dir="ltr">{c.reference}</span> · {t("contracts.daysLeft", { days: d.daysLeft })}
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <form method="get" className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs font-medium">
          {t("fields.status")}
          <Select name="status" defaultValue={status} className="w-48">
            <option value="">{t("filters.allStatuses")}</option>
            {CONTRACT_STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-xs font-medium">
          {t("fields.academy")}
          <Select name="academy" defaultValue={academyId} className="w-56">
            <option value="">{t("filters.allAcademies")}</option>
            {academies.map((a) => <option key={a.id} value={a.id}>{a.nameEn}</option>)}
          </Select>
        </label>
        <button type="submit" className="h-9 rounded-control bg-primary px-4 text-sm text-primary-foreground">{t("filters.apply")}</button>
      </form>

      {contracts.length === 0 ? (
        <EmptyState title={t("contracts.empty")} description={canManage ? t("contracts.emptyHint") : undefined} />
      ) : (
        <Panel className="overflow-x-auto">
          <Table>
            <THead>
              <TR>
                <TH>{t("fields.academy")}</TH>
                <TH>{t("fields.reference")}</TH>
                <TH>{t("fields.status")}</TH>
                <TH>{t("fields.period")}</TH>
                <TH>{t("fields.billingBasis")}</TH>
                <TH className="text-end">{t("fields.rate")}</TH>
                <TH className="text-end">{t("fields.slots")}</TH>
                <TH className="text-end">{t("fields.upcoming")}</TH>
              </TR>
            </THead>
            <TBody>
              {shown.map(({ c, d }) => (
                <TR key={c.id}>
                  <TD className="max-w-64"><AcademyName academy={c.academy} locale={locale} /></TD>
                  <TD className="whitespace-nowrap">
                    <Link href={`/${locale}/app/academies/contracts/${c.id}`} className="font-mono text-xs hover:underline" dir="ltr">{c.reference}</Link>
                    <span className="block truncate text-xs text-muted-foreground">{c.title} · v{c.version}</span>
                  </TD>
                  <TD><OpsStatus status={d.label} /></TD>
                  <TD className="whitespace-nowrap font-mono text-xs" dir="ltr">{c.startsOn} → {c.endsOn}</TD>
                  <TD className="whitespace-nowrap">{t(`billing.${c.billingBasis}`)}</TD>
                  <TD className="whitespace-nowrap text-end font-mono text-xs" dir="ltr">
                    {fmtMinor(c.rateMinor, c.currency, locale) ?? <span className="text-muted-foreground">{t("contracts.notRecorded")}</span>}
                  </TD>
                  <TD className="text-end tabular-nums">{c.slotCount}</TD>
                  <TD className="text-end tabular-nums">{c.upcomingSessions}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
