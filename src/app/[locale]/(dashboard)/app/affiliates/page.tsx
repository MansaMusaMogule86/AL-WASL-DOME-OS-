import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { fmtDate } from "@/components/affiliates/affiliate-ui";
import { StatTile } from "@/components/billing/billing-ui";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { smallBtn } from "@/components/sports/sports-ui";
import { PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatMoney, money } from "@/lib/money";
import { affiliateSummary } from "@/modules/affiliates/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("affiliates"))("overviewTitle") };
}

/** Affiliate overview (D-058): the programme at a glance and what needs doing next. */
export default async function AffiliateOverviewPage() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "affiliates.read");
  const t = await getTranslations("affiliates");
  const s = await affiliateSummary(actor);
  const m = (minor: string) => formatMoney(money(BigInt(minor), "AED"), locale);
  const base = `/${locale}/app/affiliates`;

  // What needs attention, most urgent first; each item links to where it is done.
  const todo: { text: string; href: string; tone: "warning" | "info" | "neutral" }[] = [];
  if (s.payoutsToPay) todo.push({ text: t("todoPay", { n: s.payoutsToPay }), href: `${base}/payouts?status=approved`, tone: "warning" });
  if (s.payoutsAwaitingSecond) todo.push({ text: t("todoSecond", { n: s.payoutsAwaitingSecond }), href: `${base}/payouts?status=draft`, tone: "warning" });
  if (s.payoutsDraft) todo.push({ text: t("todoFirst", { n: s.payoutsDraft }), href: `${base}/payouts?status=draft`, tone: "info" });
  if (s.pendingCount && can(actor, "commissions.approve")) todo.push({ text: t("todoApprove", { n: s.pendingCount, amount: m(s.pendingMinor) }), href: `${base}/ledger?status=pending`, tone: "info" });
  if (s.readyToPayAffiliates) todo.push({ text: t("todoReady", { n: s.readyToPayAffiliates }), href: `${base}/payouts`, tone: "info" });
  for (const c of s.expiringCodes) todo.push({ text: t("todoExpiring", { code: c.code, name: c.affiliateName, date: fmtDate(c.expiresOn, locale) }), href: `${base}/referrals`, tone: "neutral" });
  if (s.dormant.length) todo.push({ text: t("todoDormant", { n: s.dormant.length, names: s.dormant.map((d) => d.name).join(", ") }), href: `${base}/directory`, tone: "neutral" });

  const links = [
    { href: `${base}/directory`, label: t("directoryTitle"), hint: t("linkDirectory", { n: s.totalAffiliates }) },
    { href: `${base}/referrals`, label: t("referralsTitle"), hint: t("linkReferrals", { n: s.activeCodes }) },
    { href: `${base}/rules`, label: t("rulesTitle"), hint: t("linkRules") },
    { href: `${base}/ledger`, label: t("ledgerTitle"), hint: t("linkLedger", { n: s.pendingCount }) },
    { href: `${base}/payouts`, label: t("payoutsTitle"), hint: t("linkPayouts", { min: m(s.minPayoutMinor) }) },
  ];

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="affiliate-overview">
      <PageHeader title={t("overviewTitle")} subtitle={t("overviewSubtitle")}
        actions={can(actor, "referrals.record") ? <Link href={`${base}/referrals`} className={smallBtn}>{t("recordReferral")}</Link> : null} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label={t("kpiActive", { codes: s.activeCodes })}>{s.activeAffiliates}</StatTile>
        <StatTile label={t("kpiReferred", { n: s.referredMonth })}>{m(s.referredValueMonthMinor)}</StatTile>
        <StatTile label={t("kpiEarned")}>{m(s.earnedMonthMinor)}</StatTile>
        <StatTile label={t("kpiPaidYtd")} tone="success">{m(s.paidYtdMinor)}</StatTile>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label={t("kpiPending", { n: s.pendingCount })}>{m(s.pendingMinor)}</StatTile>
        <StatTile label={t("kpiOwed")}>{m(s.owedMinor)}</StatTile>
        <StatTile label={t("kpiExpected")}>{m(s.expectedMinor)}</StatTile>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-2">
        <Panel>
          <h2 className="border-b p-3 font-medium">{t("needsAttention")}</h2>
          {todo.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("allClear")}</p> : (
            <ul className="divide-y">
              {todo.map((x, i) => (
                <li key={i}>
                  <Link href={x.href} className="flex items-center gap-2 p-3 text-sm hover:bg-muted">
                    <span className={x.tone === "warning" ? "size-2 shrink-0 rounded-full bg-warning" : x.tone === "info" ? "size-2 shrink-0 rounded-full bg-info" : "size-2 shrink-0 rounded-full bg-muted-foreground/60"} aria-hidden />
                    <span className="min-w-0 flex-1">{x.text}</span><span aria-hidden className="text-muted-foreground rtl:rotate-180">›</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel>
          <h2 className="border-b p-3 font-medium">{t("topThisMonth")}</h2>
          {s.top.month.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noReferralsMonth")}</p> : (
            <Table>
              <caption className="sr-only">{t("topThisMonth")}</caption>
              <THead><TR><TH>{t("affiliate")}</TH><TH className="text-end">{t("uses")}</TH><TH className="text-end">{t("bookingValue")}</TH><TH className="text-end">{t("commission")}</TH></TR></THead>
              <TBody>{s.top.month.map((a) => (
                <TR key={a.id}><TD className="font-medium">{a.name}<span className="block text-xs font-normal text-muted-foreground">{t(`categories.${a.category}`)}</span></TD>
                  <TD className="text-end tabular-nums">{a.bookings}</TD><TD className="text-end tabular-nums">{m(a.valueMinor)}</TD><TD className="text-end tabular-nums">{m(a.commissionMinor)}</TD></TR>))}
              </TBody>
            </Table>
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel>
          <h2 className="border-b p-3 font-medium">{t("latestReferrals")}</h2>
          {s.recent.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noReferrals")}</p> : (
            <Table>
              <caption className="sr-only">{t("latestReferrals")}</caption>
              <THead><TR><TH>{t("booking")}</TH><TH>{t("affiliate")}</TH><TH>{t("bookingStatus")}</TH><TH>{t("recorded")}</TH></TR></THead>
              <TBody>{s.recent.map((r) => (
                <TR key={r.reference}><TD className="font-mono text-xs" dir="ltr">{r.reference}</TD>
                  <TD>{r.affiliateName}<span className="block font-mono text-xs text-muted-foreground" dir="ltr">{r.code}</span></TD>
                  <TD>{t.has(`bookingStatuses.${r.status}`) ? t(`bookingStatuses.${r.status}`) : r.status}</TD>
                  <TD className="whitespace-nowrap text-xs">{fmtWhen(r.recordedAt, locale)}</TD></TR>))}
              </TBody>
            </Table>
          )}
        </Panel>
        <Panel>
          <h2 className="border-b p-3 font-medium">{t("manage")}</h2>
          <ul className="divide-y">
            {links.map((l) => (
              <li key={l.href}><Link href={l.href} className="grid gap-0.5 p-3 text-sm hover:bg-muted"><span className="font-medium">{l.label}</span><span className="text-xs text-muted-foreground">{l.hint}</span></Link></li>
            ))}
          </ul>
        </Panel>
      </div>
      <p className="text-xs text-muted-foreground">{t("overviewFootnote")}</p>
    </div>
  );
}
