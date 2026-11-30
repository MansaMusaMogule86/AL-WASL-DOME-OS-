import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { academyName, fmtDay, Money, StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { smallBtn } from "@/components/sports/sports-ui";
import { PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { listBalances } from "@/modules/billing/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("billing"))("balancesTitle") };
}

/** Outstanding balances per academy with aging by days past due (D-055). Derived from issued documents only. */
export default async function BalancesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "invoices.read");
  const t = await getTranslations("billing");
  const sp = await searchParams;
  const rows = await listBalances(actor);
  const sum = (k: "outstandingMinor" | "d30" | "d60" | "d90" | "d90plus" | "currentMinor" | "unallocatedMinor") =>
    rows.reduce((a, r) => a + BigInt(r[k]), 0n).toString();
  const overdue = (BigInt(sum("d30")) + BigInt(sum("d60")) + BigInt(sum("d90")) + BigInt(sum("d90plus"))).toString();
  const inv = `/${locale}/app/academies/invoices`;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="billing-balances">
      <PageHeader title={t("balancesTitle")} subtitle={t("balancesSubtitle")}
        actions={<Link href={inv} className={smallBtn}>{t("invoicesTitle")}</Link>} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label={t("kpi.outstanding")}><Money minor={sum("outstandingMinor")} locale={locale} /></StatTile>
        <StatTile label={t("kpi.notYetDue")}><Money minor={sum("currentMinor")} locale={locale} /></StatTile>
        <StatTile label={t("kpi.overdueTotal")} tone={BigInt(overdue) > 0n ? "danger" : undefined}><Money minor={overdue} locale={locale} /></StatTile>
        <StatTile label={t("kpi.unallocated")}><Money minor={sum("unallocatedMinor")} locale={locale} /></StatTile>
      </div>
      <Panel>
        {rows.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noBalances")}</p> : (
          <Table>
            <caption className="sr-only">{t("balancesTitle")}</caption>
            <THead><TR>
              <TH>{t("academy")}</TH><TH className="text-end">{t("invoicedCol")}</TH><TH className="text-end">{t("paid")}</TH>
              <TH className="text-end">{t("outstanding")}</TH><TH className="text-end">{t("aging.current")}</TH><TH className="text-end">{t("aging.d30")}</TH>
              <TH className="text-end">{t("aging.d60")}</TH><TH className="text-end">{t("aging.d90")}</TH><TH className="text-end">{t("aging.d90plus")}</TH>
              <TH>{t("oldestDue")}</TH><TH><span className="sr-only">{t("actions")}</span></TH>
            </TR></THead>
            <TBody>
              {rows.map((r) => {
                const late = BigInt(r.d30) + BigInt(r.d60) + BigInt(r.d90) + BigInt(r.d90plus) > 0n;
                return (
                  <TR key={r.academyId}>
                    <TD className="font-medium">{academyName(r.nameEn, r.nameAr, locale)}
                      {BigInt(r.unallocatedMinor) > 0n ? <span className="block text-xs text-muted-foreground">{t("unallocated")}: <Money minor={r.unallocatedMinor} locale={locale} /></span> : null}</TD>
                    <TD className="text-end"><Money minor={r.invoicedMinor} locale={locale} /></TD>
                    <TD className="text-end"><Money minor={r.paidMinor} locale={locale} /></TD>
                    <TD className={late ? "text-end font-semibold text-danger" : "text-end font-semibold"}><Money minor={r.outstandingMinor} locale={locale} /></TD>
                    <TD className="text-end"><Money minor={r.currentMinor} locale={locale} /></TD>
                    <TD className="text-end"><Money minor={r.d30} locale={locale} /></TD>
                    <TD className="text-end"><Money minor={r.d60} locale={locale} /></TD>
                    <TD className="text-end"><Money minor={r.d90} locale={locale} /></TD>
                    <TD className="text-end"><Money minor={r.d90plus} locale={locale} /></TD>
                    <TD className="whitespace-nowrap">{fmtDay(r.oldestDue, locale)}</TD>
                    <TD><Link className={smallBtn} href={`${inv}?academy=${r.academyId}`}>{t("viewInvoices")}</Link></TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
        <p className="border-t p-3 text-xs text-muted-foreground">{t("balancesHint")}</p>
      </Panel>
    </div>
  );
}
