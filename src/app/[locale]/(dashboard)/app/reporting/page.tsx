import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { Amount, one, type Search } from "@/components/bookings/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { Alert, Input, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { addDays, businessDateOf, businessDayRange } from "@/lib/dates";
import { facilityReport } from "@/modules/administration/server/queries";
import { safeBusinessDate } from "@/modules/dashboard/server/executive";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.reporting") };
}

/** Operations report (module 24): bookings and booked value per facility for a date range. Agreed price, not payments. */
export default async function ReportingPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "audit.read");
  const t = await getTranslations("admin");
  const sp = await searchParams;
  const today = businessDateOf(new Date());
  const from = safeBusinessDate(one(sp.from) || undefined, addDays(today, -29));
  const to = safeBusinessDate(one(sp.to) || undefined, today);
  const rangeOk = to >= from && (Date.parse(to) - Date.parse(from)) / 86_400_000 <= 366;
  const rows = rangeOk
    ? await facilityReport(actor, businessDayRange(from).start.toISOString(), businessDayRange(to).end.toISOString())
    : [];
  const total = rows.reduce((n, r) => n + BigInt(r.bookedMinor), 0n);
  const count = rows.reduce((n, r) => n + r.bookings, 0);
  const name = (o: { nameEn: string; nameAr: string }) => (locale === "ar" ? o.nameAr : o.nameEn);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={t("reporting.title")} subtitle={t("reporting.subtitle")} />
      <form method="get" className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs font-medium">{t("reporting.from")}<Input type="date" name="from" defaultValue={from} className="w-40" /></label>
        <label className="grid gap-1 text-xs font-medium">{t("reporting.to")}<Input type="date" name="to" defaultValue={to} className="w-40" /></label>
        <button type="submit" className="h-9 rounded-control bg-primary px-4 text-sm text-primary-foreground">{t("reporting.apply")}</button>
      </form>
      {!rangeOk ? <Alert tone="warning">{t("reporting.badRange")}</Alert> : null}
      <Alert tone="info">{t("reporting.definition")}</Alert>
      {rows.length === 0 ? (
        <EmptyState title={t("reporting.empty")} description={t("reporting.emptyHint")} />
      ) : (
        <Panel className="overflow-x-auto" data-tour="reporting-table">
          <Table>
            <THead>
              <TR>
                <TH>{t("reporting.facility")}</TH>
                <TH className="text-end">{t("reporting.bookings")}</TH>
                <TH className="text-end">{t("reporting.attended")}</TH>
                <TH className="text-end">{t("reporting.noShow")}</TH>
                <TH className="text-end">{t("reporting.cancelled")}</TH>
                <TH className="text-end">{t("reporting.booked")}</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.code}>
                  <TD className="whitespace-nowrap font-medium">{name(r)} <span className="ms-1 font-mono text-xs text-muted-foreground">{r.code}</span></TD>
                  <TD className="text-end tabular">{r.bookings}</TD>
                  <TD className="text-end tabular">{r.checkedIn}</TD>
                  <TD className="text-end tabular">{r.noShow}</TD>
                  <TD className="text-end tabular">{r.cancelled}</TD>
                  <TD className="text-end"><Amount minor={r.bookedMinor} currency="AED" locale={locale} /></TD>
                </TR>
              ))}
              <TR className="font-semibold">
                <TD>{t("reporting.total")}</TD>
                <TD className="text-end tabular">{count}</TD>
                <TD colSpan={3} />
                <TD className="text-end"><Amount minor={total.toString()} currency="AED" locale={locale} /></TD>
              </TR>
            </TBody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
