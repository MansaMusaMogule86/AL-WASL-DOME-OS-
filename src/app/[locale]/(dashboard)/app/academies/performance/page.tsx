import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { AcademyName, fmtMinor, hoursLabel, one, type Search } from "@/components/academies/ops-ui";
import { Unavailable } from "@/components/academies/academy-ui";
import { Input, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { addDays, businessDateOf } from "@/lib/dates";
import { safeBusinessDate } from "@/modules/dashboard/server/executive";
import { academyPerformance } from "@/modules/academies/server/operations";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.academyPerformance") };
}

/** Operational performance per academy (D-048). Financial metrics wait for Phase 04 and are shown as "—", never 0. */
export default async function PerformancePage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "academies.read");
  const t = await getTranslations("academyOps");
  const tn = await getTranslations("nav");
  const sp = await searchParams;
  const today = businessDateOf(new Date());
  let from = safeBusinessDate(one(sp.from) || undefined, addDays(today, -30));
  let to = safeBusinessDate(one(sp.to) || undefined, addDays(today, 60));
  if (to < from) [from, to] = [to, from];
  if (Date.parse(to) - Date.parse(from) > 366 * 86_400_000) to = addDays(from, 366);
  const rows = await academyPerformance(actor, from, to);
  const totals = rows.reduce((s, r) => ({ sessions: s.sessions + r.sessions, held: s.held + r.held, noShow: s.noShow + r.noShow, minutes: s.minutes + r.bookedMinutes, cancelled: s.cancelled + r.cancelled }), { sessions: 0, held: 0, noShow: 0, minutes: 0, cancelled: 0 });
  // Attendance = held ÷ (held + no-show); undefined when nothing has happened yet (no divide-by-zero, no fake 0 %).
  const rate = (held: number, noShow: number) => (held + noShow === 0 ? null : Math.round((held / (held + noShow)) * 100));
  const pending = t("performance.pendingFinance");

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={tn("items.academyPerformance")} subtitle={t("performance.subtitle")} />
      <form method="get" className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs font-medium">{t("fields.from")}<Input name="from" type="date" dir="ltr" defaultValue={from} className="w-40" /></label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.to")}<Input name="to" type="date" dir="ltr" defaultValue={to} className="w-40" /></label>
        <button type="submit" className="h-9 rounded-control bg-primary px-4 text-sm text-primary-foreground">{t("filters.apply")}</button>
      </form>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          [t("performance.sessions"), String(totals.sessions)],
          [t("performance.bookedHours"), hoursLabel(totals.minutes, t)],
          [t("performance.attendance"), rate(totals.held, totals.noShow) == null ? "—" : `${rate(totals.held, totals.noShow)}%`],
          [t("performance.cancelled"), String(totals.cancelled)],
        ].map(([label, value]) => (
          <Panel key={label} className="grid gap-1 p-4">
            <span className="text-xs text-muted-foreground">{label}</span>
            <span className="text-2xl font-semibold tabular-nums">{value}</span>
          </Panel>
        ))}
      </div>

      <Panel className="overflow-x-auto">
        <Table>
          <THead>
            <TR>
              <TH>{t("fields.academy")}</TH>
              <TH className="text-end">{t("performance.activeContracts")}</TH>
              <TH className="text-end">{t("performance.sessions")}</TH>
              <TH className="text-end">{t("performance.held")}</TH>
              <TH className="text-end">{t("performance.upcoming")}</TH>
              <TH className="text-end">{t("performance.cancelled")}</TH>
              <TH className="text-end">{t("performance.noShow")}</TH>
              <TH className="text-end">{t("performance.bookedHours")}</TH>
              <TH className="text-end">{t("performance.attendance")}</TH>
              <TH className="text-end">{t("performance.contractedValue")}</TH>
              <TH className="text-end">{t("performance.invoiced")}</TH>
              <TH className="text-end">{t("performance.outstanding")}</TH>
              <TH>{t("performance.nextRenewal")}</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => {
              const att = rate(r.held, r.noShow);
              return (
                <TR key={r.academy.id}>
                  <TD className="max-w-60"><AcademyName academy={r.academy} locale={locale} /></TD>
                  <TD className="text-end tabular-nums">{r.activeContracts}</TD>
                  <TD className="text-end tabular-nums">{r.sessions}</TD>
                  <TD className="text-end tabular-nums">{r.held}</TD>
                  <TD className="text-end tabular-nums">{r.upcoming}</TD>
                  <TD className="text-end tabular-nums">{r.cancelled}</TD>
                  <TD className="text-end tabular-nums">{r.noShow}</TD>
                  <TD className="whitespace-nowrap text-end tabular-nums">{r.bookedMinutes ? hoursLabel(r.bookedMinutes, t) : "—"}</TD>
                  <TD className="text-end tabular-nums">{att == null ? <Unavailable reason={t("performance.noOutcomesYet")} /> : `${att}%`}</TD>
                  <TD className="whitespace-nowrap text-end font-mono text-xs" dir="ltr">
                    {r.sessions === 0 ? "—" : (fmtMinor(r.contractedValueMinor, r.currency, locale) ?? <Unavailable reason={t("performance.rateUnknown")} />)}
                  </TD>
                  <TD className="text-end"><Unavailable reason={pending} /></TD>
                  <TD className="text-end"><Unavailable reason={pending} /></TD>
                  <TD dir="ltr" className="whitespace-nowrap text-start font-mono text-xs">{r.nextRenewal ?? "—"}</TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </Panel>
      <Panel className="grid gap-1 p-4 text-xs text-muted-foreground">
        <h2 className="text-sm font-semibold text-foreground">{t("performance.definitionsTitle")}</h2>
        {["sessions", "bookedHours", "attendance", "contractedValue", "finance"].map((k) => <p key={k}>{t(`performance.definitions.${k}`)}</p>)}
      </Panel>
    </div>
  );
}
