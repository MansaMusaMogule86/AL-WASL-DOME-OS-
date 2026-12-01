import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { one, type Search } from "@/components/bookings/ops-ui";
import { MonthNav } from "@/components/finance/month-nav";
import { linkBtn } from "@/components/engagement/engagement-ui";
import { Badge, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { agedReceivables, managementSummary, vatSummary } from "@/modules/finance/server/reports";

export async function generateMetadata() {
  return { title: (await getTranslations("finance"))("repTitle") };
}

/** Financial reports (D-060): VAT summary, management summary, aged receivables and audited CSV exports. */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "finance.export");
  const t = await getTranslations("finance");
  const sp = await searchParams;
  const current = businessDateOf(new Date()).slice(0, 7);
  const q = one(sp.month);
  const month = /^\d{4}-\d{2}$/.test(q) && q <= current ? q : current;
  const [vat, pl, aged] = await Promise.all([vatSummary(actor, month), managementSummary(actor, month), agedReceivables(actor)]);
  const fmt = (minor: string | bigint) => {
    const s = String(minor);
    return s.startsWith("-") ? `−${formatMoney(money(BigInt(s.slice(1)), "AED"), locale)}` : formatMoney(money(BigInt(s), "AED"), locale);
  };
  const buckets = [["current", (a: number) => a <= 0], ["d30", (a: number) => a >= 1 && a <= 30], ["d60", (a: number) => a >= 31 && a <= 60],
    ["d90", (a: number) => a >= 61 && a <= 90], ["d90plus", (a: number) => a > 90]] as const;
  const bucketTotal = (f: (a: number) => boolean) => aged.filter((x) => f(x.age)).reduce((a, x) => a + BigInt(x.amountMinor), 0n);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="finance-reports">
      <PageHeader title={t("repTitle")} subtitle={t("repSubtitle")} />
      <MonthNav base={`/${locale}/app/finance/reports`} month={month} current={current} locale={locale} label={t("month")} />

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
          <h2 className="font-medium">{t("vatTitle")} <Badge tone="neutral">{t("vatRate", { rate: vat.rateBp / 100 })}</Badge></h2>
        </div>
        <Table>
          <caption className="sr-only">{t("vatTitle")}</caption>
          <THead><TR><TH>{t("vatSource")}</TH><TH className="text-end">{t("net")}</TH><TH className="text-end">{t("vatCol")}</TH></TR></THead>
          <TBody>
            {vat.lines.map((l) => <TR key={l.key}><TD>{t(`vatLine.${l.key}`)}</TD><TD className="text-end tabular-nums">{fmt(l.netMinor)}</TD><TD className="text-end tabular-nums">{fmt(l.vatMinor)}</TD></TR>)}
            <TR><TD className="font-semibold">{t("vatOutput")}</TD><TD /><TD className="text-end font-semibold tabular-nums">{fmt(vat.outputMinor)}</TD></TR>
            <TR><TD>{t("vatInput")}</TD><TD className="text-end tabular-nums">{fmt(vat.inputNetMinor)}</TD><TD className="text-end tabular-nums">−{fmt(vat.inputMinor)}</TD></TR>
            <TR><TD className="font-semibold">{t("vatNet")}</TD><TD /><TD className="text-end text-lg font-semibold tabular-nums">{fmt(vat.netMinor)}</TD></TR>
          </TBody>
        </Table>
        <p className="border-t p-3 text-xs text-muted-foreground">{t("vatNote")}</p>
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("plTitle")}</h2>
        <dl className="grid gap-2 p-3 text-sm">
          <div className="flex justify-between"><dt>{t("plBookings")}</dt><dd className="tabular-nums">{fmt(pl.bookingsMinor)}</dd></div>
          <div className="flex justify-between"><dt>{t("plPos")}</dt><dd className="tabular-nums">{fmt(pl.posMinor)}</dd></div>
          <div className="flex justify-between"><dt>{t("plAcademies")}</dt><dd className="tabular-nums">{fmt(pl.academiesMinor)}</dd></div>
          <div className="flex justify-between text-muted-foreground"><dt>{t("refTitle")}</dt><dd className="tabular-nums">−{fmt(pl.refundsMinor)}</dd></div>
          <div className="flex justify-between border-t pt-2 font-semibold"><dt>{t("plIncome")}</dt><dd className="tabular-nums">{fmt(pl.incomeMinor)}</dd></div>
          {pl.expenses.map((e) => <div key={e.category} className="flex justify-between text-muted-foreground"><dt>{t(`expCat.${e.category}`)}</dt><dd className="tabular-nums">−{fmt(e.totalMinor)}</dd></div>)}
          <div className="flex justify-between border-t pt-2"><dt>{t("plExpenses")}</dt><dd className="tabular-nums">−{fmt(pl.expensesMinor)}</dd></div>
          <div className={`flex justify-between border-t pt-2 text-lg font-semibold ${pl.resultMinor.startsWith("-") ? "text-danger" : ""}`}><dt>{t("plResult")}</dt><dd className="tabular-nums">{fmt(pl.resultMinor)}</dd></div>
        </dl>
        <p className="border-t p-3 text-xs text-muted-foreground">{t("plNote")}</p>
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("agedTitle")}</h2>
        <div className="grid gap-3 p-3 sm:grid-cols-5">{buckets.map(([k, f]) => (
          <div key={k} className="rounded-control border p-2 text-sm"><span className="block text-xs text-muted-foreground">{t(`aged.${k}`)}</span>
            <span className="font-semibold tabular-nums">{fmt(bucketTotal(f))}</span></div>))}
        </div>
        {aged.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("agedNone")}</p> : (
          <Table>
            <caption className="sr-only">{t("agedTitle")}</caption>
            <THead><TR><TH>{t("agedWho")}</TH><TH>{t("agedRef")}</TH><TH className="text-end">{t("agedDays")}</TH><TH className="text-end">{t("outstanding")}</TH></TR></THead>
            <TBody>{aged.slice(0, 50).map((a, i) => (
              <TR key={i}><TD>{a.party}</TD><TD className="font-mono text-xs" dir="ltr">{a.ref}<span className="ms-1 text-muted-foreground">{a.kind === "invoice" ? t("agedInvoice") : t("agedBooking")}</span></TD>
                <TD className={`text-end tabular-nums ${a.age > 30 ? "font-semibold text-danger" : ""}`}>{a.age}</TD><TD className="text-end tabular-nums">{fmt(a.amountMinor)}</TD></TR>))}
            </TBody>
          </Table>
        )}
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("exportTitle")}</h2>
        <div className="flex flex-wrap gap-2 p-3">{(["payments", "invoices", "refunds", "expenses"] as const).map((r) => (
          <a key={r} className={linkBtn} href={`/api/v1/finance/export?report=${r}&month=${month}`} download>{t(`export.${r}`)}</a>))}
        </div>
        <p className="border-t p-3 text-xs text-muted-foreground">{t("exportNote")}</p>
      </Panel>
    </div>
  );
}
