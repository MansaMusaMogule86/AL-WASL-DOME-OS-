import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { fmtDate } from "@/components/affiliates/affiliate-ui";
import { StatTile } from "@/components/billing/billing-ui";
import { one, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { smallBtn } from "@/components/sports/sports-ui";
import { Field, Input, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { addDays, businessDateOf, parseBusinessDate, type BusinessDate } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { affiliatePerformance } from "@/modules/affiliates/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("affiliates"))("performanceTitle") };
}

const PRESETS = [30, 90, 365] as const;
const validDate = (v: string): BusinessDate | null => { try { return parseBusinessDate(v) as unknown as BusinessDate; } catch { return null; } };

/** Affiliate performance analytics (D-058): who brings what, how much of it is played, and what it earns. Read-only. */
export default async function AffiliatePerformancePage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "affiliates.read");
  const t = await getTranslations("affiliates");
  const sp = await searchParams;
  const today = businessDateOf(new Date());
  const days = PRESETS.find((d) => String(d) === one(sp.days));
  let to = validDate(one(sp.to)) ?? today;
  let from = validDate(one(sp.from)) ?? addDays(to, -((days ?? 90) - 1));
  if (days) { to = today; from = addDays(today, -(days - 1)); }
  if (from > to) [from, to] = [to, from];
  const p = await affiliatePerformance(actor, from, to);
  const m = (minor: string | bigint) => formatMoney(money(BigInt(minor), "AED"), locale);
  const sum = (f: (r: (typeof p.affiliates)[number]) => string | number) => p.affiliates.reduce((a, r) => a + BigInt(f(r)), 0n);
  const referred = sum((r) => r.referred), played = sum((r) => r.played), lost = sum((r) => r.lost);
  const value = sum((r) => r.valueMinor), earned = sum((r) => r.earnedMinor);
  const pctOf = (a: bigint | number, b: bigint | number) => (Number(b) ? Math.round((Number(a) / Number(b)) * 100) : 0);
  const costShare = pctOf(earned, value);
  const maxMonth = p.months.reduce((a, x) => (BigInt(x.valueMinor) > a ? BigInt(x.valueMinor) : a), 1n);
  const monthLabel = (mm: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-AE" : "en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${mm}-15T00:00:00Z`));
  const active = p.affiliates.filter((a) => a.referred > 0);
  const quiet = p.affiliates.filter((a) => a.referred === 0 && a.status === "active");
  const href = (q: Record<string, string>) => `/${locale}/app/affiliates/performance?${new URLSearchParams(q)}`;

  const breakdown = ({ title, rows, label }: { title: string; rows: { key: string; count: number; valueMinor: string }[]; label: (k: string) => string }) => {
    const max = rows.reduce((a, r) => (BigInt(r.valueMinor) > a ? BigInt(r.valueMinor) : a), 1n);
    return (
      <Panel>
        <h2 className="border-b p-3 font-medium">{title}</h2>
        {rows.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noData")}</p> : (
          <ul className="grid gap-2 p-3 text-sm">
            {rows.map((r) => (
              <li key={r.key} className="grid gap-1">
                <div className="flex justify-between gap-2"><span className="truncate">{label(r.key)}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{t("bookingsN", { n: r.count })} · {m(r.valueMinor)}</span></div>
                <div className="h-1.5 rounded-full bg-muted" aria-hidden><div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(2, Number((BigInt(r.valueMinor) * 100n) / max))}%` }} /></div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    );
  };

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="affiliate-performance">
      <PageHeader title={t("performanceTitle")} subtitle={t("performanceSubtitle", { from: fmtDate(from, locale), to: fmtDate(to, locale) })} />

      <Panel className="flex flex-wrap items-end gap-3 p-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("period")}>
          {PRESETS.map((d) => (
            <Link key={d} href={href({ days: String(d) })} aria-current={days === d ? "page" : undefined}
              className={days === d ? `${smallBtn} border-brand bg-brand/15` : smallBtn}>{t("lastNDays", { n: d })}</Link>
          ))}
        </div>
        <form method="get" action={`/${locale}/app/affiliates/performance`} className="flex flex-wrap items-end gap-2" aria-label={t("customPeriod")}>
          <Field label={t("from")} htmlFor="pf-from"><Input id="pf-from" name="from" type="date" defaultValue={from} /></Field>
          <Field label={t("to")} htmlFor="pf-to"><Input id="pf-to" name="to" type="date" defaultValue={to} /></Field>
          <button type="submit" className={smallBtn}>{t("apply")}</button>
        </form>
      </Panel>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatTile label={t("pfReferred")}>{String(referred)}</StatTile>
        <StatTile label={t("pfPlayedRate")}>{pctOf(played, played + lost)}%</StatTile>
        <StatTile label={t("pfValue")}>{m(value)}</StatTile>
        <StatTile label={t("pfEarned")}>{m(earned)}</StatTile>
        <StatTile label={t("pfCostShare")}>{costShare}%</StatTile>
      </div>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("trendTitle")}</h2>
        <div className="grid grid-cols-6 items-end gap-2 p-3" role="img" aria-label={t("trendAria")}>
          {p.months.map((x) => (
            <div key={x.month} className="grid gap-1 text-center text-[11px]">
              <span className="tabular-nums text-muted-foreground">{x.bookings ? m(x.valueMinor).replace(/\.00$/, "") : "—"}</span>
              <div className="flex h-32 items-end justify-center gap-1">
                <div className="w-1/3 rounded-t bg-brand" style={{ height: `${Math.max(2, Number((BigInt(x.valueMinor) * 100n) / maxMonth))}%` }} title={`${t("pfValue")}: ${m(x.valueMinor)}`} />
                <div className="w-1/3 rounded-t bg-success" style={{ height: `${Math.max(x.commissionMinor === "0" ? 0 : 2, Number((BigInt(x.commissionMinor) * 100n) / maxMonth))}%` }} title={`${t("pfEarned")}: ${m(x.commissionMinor)}`} />
              </div>
              <span className="font-medium">{monthLabel(x.month)}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-4 border-t px-3 py-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-brand" aria-hidden />{t("pfValue")}</span>
          <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-success" aria-hidden />{t("pfEarned")}</span>
        </div>
        <Table className="border-t">
          <caption className="sr-only">{t("trendTitle")}</caption>
          <THead><TR><TH>{t("month")}</TH><TH className="text-end">{t("uses")}</TH><TH className="text-end">{t("pfValue")}</TH><TH className="text-end">{t("pfEarned")}</TH></TR></THead>
          <TBody>{p.months.map((x) => (
            <TR key={x.month}><TD>{monthLabel(x.month)}</TD><TD className="text-end tabular-nums">{x.bookings}</TD><TD className="text-end tabular-nums">{m(x.valueMinor)}</TD><TD className="text-end tabular-nums">{m(x.commissionMinor)}</TD></TR>))}
          </TBody>
        </Table>
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("byAffiliate")}</h2>
        {active.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noData")}</p> : (
          <Table>
            <caption className="sr-only">{t("byAffiliate")}</caption>
            <THead><TR><TH>{t("affiliate")}</TH><TH className="text-end">{t("pfReferredShort")}</TH><TH className="text-end">{t("pfPlayed")}</TH><TH className="text-end">{t("pfLost")}</TH><TH className="text-end">{t("pfUpcoming")}</TH><TH className="text-end">{t("pfValue")}</TH><TH className="text-end">{t("pfAvg")}</TH><TH className="text-end">{t("pfEarned")}</TH><TH className="text-end">{t("pfPaid")}</TH><TH>{t("lastUsed")}</TH></TR></THead>
            <TBody>{active.map((a) => {
              const kept = a.referred - a.lost;
              return (
                <TR key={a.id}>
                  <TD className="font-medium"><Link className="underline-offset-2 hover:underline" href={`/${locale}/app/affiliates/ledger?affiliate=${a.id}`}>{a.name}</Link><span className="block text-xs font-normal text-muted-foreground">{t(`categories.${a.category}`)}</span></TD>
                  <TD className="text-end tabular-nums">{a.referred}</TD>
                  <TD className="text-end tabular-nums">{a.played}<span className="block text-xs text-muted-foreground">{pctOf(a.played, a.played + a.lost)}%</span></TD>
                  <TD className="text-end tabular-nums">{a.lost}</TD>
                  <TD className="text-end tabular-nums">{a.upcoming}</TD>
                  <TD className="text-end tabular-nums">{m(a.valueMinor)}</TD>
                  <TD className="text-end tabular-nums">{kept ? m(BigInt(a.valueMinor) / BigInt(kept)) : "—"}</TD>
                  <TD className="text-end tabular-nums">{m(a.earnedMinor)}</TD>
                  <TD className="text-end tabular-nums">{m(a.paidMinor)}</TD>
                  <TD className="whitespace-nowrap text-xs">{a.lastReferral ? fmtWhen(a.lastReferral, locale) : "—"}</TD>
                </TR>
              );
            })}</TBody>
          </Table>
        )}
        {quiet.length ? <p className="border-t p-3 text-xs text-muted-foreground">{t("quietAffiliates", { names: quiet.map((q) => q.name).join(", ") })}</p> : null}
      </Panel>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-3">
        {breakdown({ title: t("byCode"), rows: p.byCode, label: (k) => k })}
        {breakdown({ title: t("byCategory"), rows: p.byCategory, label: (k) => (t.has(`categories.${k}`) ? t(`categories.${k}`) : k) })}
        {breakdown({ title: t("byPitch"), rows: p.byResource, label: (k) => k.replace(/^DEMO\s+/i, "") })}
      </div>
      <p className="text-xs text-muted-foreground">{t("performanceFootnote")}</p>
    </div>
  );
}
