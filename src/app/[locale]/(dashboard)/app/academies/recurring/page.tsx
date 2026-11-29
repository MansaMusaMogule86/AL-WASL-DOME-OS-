import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { AcademyName, OpsNotice, OpsStatus, one, type Search } from "@/components/academies/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { Alert, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { listAllocations, listContracts } from "@/modules/academies/server/operations";
import { listAcademySummaries } from "@/modules/academies/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.academyRecurring") };
}

/** Recurring academy reservations = engine series allocated from contracts and camps (D-048). */
export default async function RecurringPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "academies.read");
  const t = await getTranslations("academyOps");
  const tn = await getTranslations("nav");
  const tw = await getTranslations("academies.weekday");
  const sp = await searchParams;
  const academyId = /^[0-9a-f-]{36}$/i.test(one(sp.academy)) ? one(sp.academy) : "";
  const status = ["active", "ended", "cancelled"].includes(one(sp.status)) ? one(sp.status) : "";
  const [rows, academies, active] = await Promise.all([
    listAllocations(actor, { academyId: academyId || undefined, status: status || undefined }),
    listAcademySummaries(actor, 200),
    listContracts(actor, { status: "active" }),
  ]);
  const unallocated = active.filter((c) => c.upcomingSessions === 0);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={tn("items.academyRecurring")} subtitle={t("recurring.subtitle")} />
      <OpsNotice sp={sp} />
      {unallocated.length > 0 ? (
        <Alert tone="warning">
          <strong className="block">{t("recurring.unallocated")}</strong>
          {unallocated.map((c, i) => (
            <span key={c.id}>
              {i ? " · " : ""}
              <Link className="underline" href={`/${locale}/app/academies/contracts/${c.id}`}>{c.academy.name} ({c.reference})</Link>
            </span>
          ))}
        </Alert>
      ) : null}
      <form method="get" className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs font-medium">{t("fields.academy")}
          <Select name="academy" defaultValue={academyId} className="w-56">
            <option value="">{t("filters.allAcademies")}</option>
            {academies.map((a) => <option key={a.id} value={a.id}>{a.nameEn}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.status")}
          <Select name="status" defaultValue={status} className="w-40">
            <option value="">{t("filters.allStatuses")}</option>
            {["active", "ended", "cancelled"].map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
          </Select>
        </label>
        <button type="submit" className="h-9 rounded-control bg-primary px-4 text-sm text-primary-foreground">{t("filters.apply")}</button>
      </form>
      {rows.length === 0 ? (
        <EmptyState title={t("recurring.empty")} description={t("recurring.emptyHint")} />
      ) : (
        <Panel className="overflow-x-auto">
          <Table>
            <THead>
              <TR>
                <TH>{t("fields.academy")}</TH>
                <TH>{t("fields.source")}</TH>
                <TH>{t("fields.slot")}</TH>
                <TH>{t("fields.facility")}</TH>
                <TH>{t("fields.period")}</TH>
                <TH>{t("fields.status")}</TH>
                <TH className="text-end">{t("fields.sessions")}</TH>
                <TH className="text-end">{t("fields.upcoming")}</TH>
                <TH className="text-end">{t("fields.cancelled")}</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD className="max-w-60"><AcademyName academy={r.academy} locale={locale} /></TD>
                  <TD className="whitespace-nowrap">
                    <Link className="hover:underline" href={`/${locale}/app/academies/${r.source === "contract" ? `contracts/${r.sourceId}` : "camps"}`}>
                      {t(`source.${r.source}`)} · <span dir="ltr">{r.sourceLabel}</span>
                    </Link>
                  </TD>
                  <TD className="whitespace-nowrap">{tw(String(r.weekday))} <span dir="ltr" className="font-mono text-xs">{r.startTime}</span> · {t("units.minutes", { m: r.durationMinutes })}</TD>
                  <TD className="whitespace-nowrap">{r.resourceName.replace(/^DEMO\s+/i, "")}</TD>
                  <TD dir="ltr" className="whitespace-nowrap text-start font-mono text-xs">{r.validFrom} → {r.validTo}</TD>
                  <TD><OpsStatus status={r.status} /></TD>
                  <TD className="text-end tabular-nums">{r.total}</TD>
                  <TD className="text-end tabular-nums">{r.upcoming}</TD>
                  <TD className="text-end tabular-nums">{r.cancelled}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
