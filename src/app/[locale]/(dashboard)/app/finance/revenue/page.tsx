import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { StatTile } from "@/components/billing/billing-ui";
import { one, type Search } from "@/components/bookings/ops-ui";
import { MonthNav } from "@/components/finance/month-nav";
import { PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { revenueMonth } from "@/modules/finance/server/reports";

export async function generateMetadata() {
  return { title: (await getTranslations("finance"))("revTitle") };
}

/** Revenue dashboard (D-060): money collected vs. games booked, by day, source, method and pitch — from recorded documents only. */
export default async function RevenuePage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "invoices.read");
  const t = await getTranslations("finance");
  const sp = await searchParams;
  const current = businessDateOf(new Date()).slice(0, 7);
  const q = one(sp.month);
  const month = /^\d{4}-\d{2}$/.test(q) && q <= current ? q : current;
  const r = await revenueMonth(actor, month);
  const fmt = (minor: string | bigint) => formatMoney(money(BigInt(minor), "AED"), locale);
  const net = BigInt(r.collectedMinor) - BigInt(r.refundedMinor);
  const peak = r.days.reduce((a, d) => { const v = BigInt(d.collectedMinor) > BigInt(d.bookedMinor) ? BigInt(d.collectedMinor) : BigInt(d.bookedMinor); return v > a ? v : a; }, 1n);
  const pct = (v: string) => `${Number((BigInt(v) * 1000n) / peak) / 10}%`;
  const share = (v: string) => (BigInt(r.collectedMinor) > 0n ? `${Number((BigInt(v) * 1000n) / BigInt(r.collectedMinor)) / 10}%` : "—");
  const topValue = r.facilities[0] ? BigInt(r.facilities[0].valueMinor) || 1n : 1n;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="revenue">
      <PageHeader title={t("revTitle")} subtitle={t("revSubtitle")} />
      <MonthNav base={`/${locale}/app/finance/revenue`} month={month} current={current} locale={locale} label={t("month")} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label={t("revCollectedNet")} tone="success">{fmt(net)}</StatTile>
        <StatTile label={t("revBooked")}>{fmt(r.bookedMinor)}<span className="block text-xs font-normal text-muted-foreground">{t("revBookings", { n: r.bookings })}</span></StatTile>
        <StatTile label={t("revUnpaidPlayed")} tone={r.unpaidPlayed ? "danger" : undefined}>{fmt(r.unpaidPlayedMinor)}<span className="block text-xs font-normal text-muted-foreground">{t("revUnpaidN", { n: r.unpaidPlayed })}</span></StatTile>
        <StatTile label={t("revExpenses")}>{fmt(r.expensesMinor)}</StatTile>
      </div>

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
          <h2 className="font-medium">{t("revDaily")}</h2>
          <p className="flex gap-3 text-xs text-muted-foreground"><span className="flex items-center gap-1"><span className="inline-block h-2 w-3 rounded bg-primary" />{t("revLegendCollected")}</span>
            <span className="flex items-center gap-1"><span className="inline-block h-2 w-3 rounded bg-muted-foreground/40" />{t("revLegendBooked")}</span></p>
        </div>
        <div className="flex h-48 items-end gap-1 overflow-x-auto p-3" role="img" aria-label={t("revDailyAria")}>
          {r.days.map((d) => (
            <div key={d.day} className="flex h-full min-w-3 flex-1 flex-col justify-end" title={`${d.day}: ${fmt(d.collectedMinor)} / ${fmt(d.bookedMinor)}`}>
              <div className="flex h-full items-end gap-px">
                <span className="block w-1/2 rounded-t bg-primary" style={{ height: pct(d.collectedMinor) }} />
                <span className="block w-1/2 rounded-t bg-muted-foreground/40" style={{ height: pct(d.bookedMinor) }} />
              </div>
              <span className="mt-1 text-center text-[10px] text-muted-foreground">{Number(d.day.slice(8))}</span>
            </div>))}
        </div>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel>
          <h2 className="border-b p-3 font-medium">{t("revBySource")}</h2>
          <dl className="grid gap-2 p-3 text-sm">
            {([["kindBooking", r.bookingsMinor], ["posTitle", r.posMinor], ["academy", r.academiesMinor]] as const).map(([k, v]) => (
              <div key={k} className="flex justify-between"><dt>{t(k)}</dt><dd className="tabular-nums">{fmt(v)} <span className="text-xs text-muted-foreground">{share(v)}</span></dd></div>))}
            <div className="flex justify-between text-muted-foreground"><dt>{t("refTitle")}</dt><dd className="tabular-nums">−{fmt(r.refundedMinor)}</dd></div>
            <div className="flex justify-between border-t pt-2 font-semibold"><dt>{t("revCollectedNet")}</dt><dd className="tabular-nums">{fmt(net)}</dd></div>
          </dl>
        </Panel>
        <Panel>
          <h2 className="border-b p-3 font-medium">{t("revByMethod")}</h2>
          <dl className="grid gap-2 p-3 text-sm">
            {([["cash", r.cashMinor], ["card", r.cardMinor], ["otherMethods", r.otherMinor]] as const).map(([k, v]) => (
              <div key={k} className="flex justify-between"><dt>{t(k)}</dt><dd className="tabular-nums">{fmt(v)} <span className="text-xs text-muted-foreground">{share(v)}</span></dd></div>))}
            <div className="flex justify-between border-t pt-2 text-muted-foreground"><dt>{t("revOpenInvoices")}</dt><dd className="tabular-nums">{fmt(r.invoicesOpenMinor)}</dd></div>
          </dl>
        </Panel>
      </div>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("revByPitch")}</h2>
        {r.facilities.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("revNoBookings")}</p> : (
          <Table>
            <caption className="sr-only">{t("revByPitch")}</caption>
            <THead><TR><TH>{t("pitch")}</TH><TH className="text-end">{t("revBookingsCol")}</TH><TH className="text-end">{t("revHours")}</TH><TH className="text-end">{t("revValue")}</TH><TH className="w-1/3"><span className="sr-only">{t("revShare")}</span></TH></TR></THead>
            <TBody>{r.facilities.map((f) => (
              <TR key={f.code}>
                <TD>{locale === "ar" ? f.nameAr : f.nameEn}<span className="ms-1 font-mono text-xs text-muted-foreground" dir="ltr">{f.code}</span></TD>
                <TD className="text-end tabular-nums">{f.count}</TD>
                <TD className="text-end tabular-nums">{f.hours}</TD>
                <TD className="text-end tabular-nums">{fmt(f.valueMinor)}</TD>
                <TD><span className="block h-2 rounded-full bg-muted"><span className="block h-2 rounded-full bg-primary" style={{ width: `${Number((BigInt(f.valueMinor) * 100n) / topValue)}%` }} /></span></TD>
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>
      <p className="text-xs text-muted-foreground">{t("revFootnote")}</p>
    </div>
  );
}
