import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { MarketingForm } from "@/components/marketing/marketing-ui";
import { smallBtn } from "@/components/sports/sports-ui";
import { Badge, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatMoney, money } from "@/lib/money";
import { RETENTION_GROUPS, retentionCohorts, retentionCustomers, retentionSummary, type RetentionGroup } from "@/modules/marketing/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("marketing"))("retTitle") };
}

/** Customer retention (D-059): who keeps coming back, who is slipping away, and one click to win them back. */
export default async function RetentionPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "marketing.read");
  const t = await getTranslations("marketing");
  const sp = await searchParams;
  const g = one(sp.group);
  const group: RetentionGroup = (RETENTION_GROUPS as string[]).includes(g) ? (g as RetentionGroup) : "at_risk";
  const lists = can(actor, "customers.read") || can(actor, "marketing.manage");
  const manage = can(actor, "marketing.manage");
  const [s, cohorts, people] = await Promise.all([retentionSummary(actor), retentionCohorts(actor), lists ? retentionCustomers(actor, group) : Promise.resolve([])]);
  const m = (minor: string | bigint) => formatMoney(money(BigInt(minor), "AED"), locale);
  const pctOf = (a: number, b: number) => (b ? `${Math.round((a * 100) / b)}%` : "—");
  const count: Record<RetentionGroup, number | null> = { at_risk: s.atRisk, lapsed: s.lapsed, active: s.active, never: s.never, top: null };
  const winBack = group === "lapsed" || group === "at_risk";
  const monthLabel = (ym: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-AE" : "en-GB", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${ym}-01T00:00:00Z`));

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="retention">
      <PageHeader title={t("retTitle")} subtitle={t("retSubtitle")} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatTile label={t("retCustomers")}>{s.customers}</StatTile>
        <StatTile label={t("retGroup.active")}>{s.active}</StatTile>
        <StatTile label={t("retGroup.at_risk")}>{s.atRisk}</StatTile>
        <StatTile label={t("retGroup.lapsed")}>{s.lapsed}</StatTile>
        <StatTile label={t("retRepeat")}>{pctOf(s.repeaters, s.visited)}</StatTile>
        <StatTile label={t("retSpend90")}>{m(s.spend90Minor)}</StatTile>
      </div>

      <Panel>
        <nav className="flex flex-wrap gap-2 border-b p-3" aria-label={t("retGroups")}>
          {RETENTION_GROUPS.map((x) => (
            <Link key={x} href={`/${locale}/app/marketing/retention?group=${x}`} aria-current={x === group ? "page" : undefined}
              className={`rounded-full border px-3 py-1 text-sm ${x === group ? "border-primary bg-primary/10 font-medium" : "text-muted-foreground"}`}>
              {t(`retGroup.${x}`)}{count[x] != null ? ` · ${count[x]}` : ""}
            </Link>))}
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-2 p-3">
          <p className="text-sm text-muted-foreground">{t(`retHint.${group}`)}</p>
          {manage && winBack ? (
            <MarketingForm op="campaign.create" back="app/marketing/retention" locale={locale}>
              <input type="hidden" name="name" value={t("retWinBackName", { group: t(`retGroup.${group}`) })} />
              <input type="hidden" name="channel" value="whatsapp" />
              <input type="hidden" name="segment" value="lapsed" />
              <input type="hidden" name="body" value={t("retWinBackBody")} />
              <button type="submit" className={smallBtn}>{t("retWinBack")}</button>
            </MarketingForm>
          ) : null}
        </div>
        {!lists ? <p className="border-t p-4 text-sm text-muted-foreground">{t("retNoList")}</p> : people.length === 0 ? (
          <p className="border-t p-4 text-sm text-muted-foreground">{t("retEmpty")}</p>
        ) : (
          <Table>
            <caption className="sr-only">{t(`retGroup.${group}`)}</caption>
            <THead><TR><TH>{t("customer")}</TH><TH className="text-end">{t("retVisits")}</TH><TH className="text-end">{t("retVisits90")}</TH><TH>{t("retLast")}</TH><TH className="text-end">{t("retSpend")}</TH><TH><span className="sr-only">{t("actions")}</span></TH></TR></THead>
            <TBody>{people.map((p) => (
              <TR key={p.id}>
                <TD><Link className="underline-offset-2 hover:underline" href={`/${locale}/app/customers/${p.id}`}>{p.name}</Link>
                  <span className="block text-xs text-muted-foreground" dir="ltr">{p.phone ?? "—"}</span>
                  {!p.consent ? <Badge tone="warning">{t("noConsentShort")}</Badge> : null}</TD>
                <TD className="text-end tabular-nums">{p.visits}</TD>
                <TD className="text-end tabular-nums">{p.visits90}</TD>
                <TD className="whitespace-nowrap text-xs">{p.lastVisit ? fmtWhen(p.lastVisit, locale) : "—"}</TD>
                <TD className="text-end tabular-nums">{m(p.spendMinor)}</TD>
                <TD>{p.phone && p.consent && can(actor, "communications.manage") ? (
                  <Link className={smallBtn} href={`/${locale}/app/marketing/whatsapp?to=customer:${p.id}`}>{t("retMessage")}</Link>) : null}</TD>
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("retCohorts")}</h2>
        {cohorts.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("retNoCohorts")}</p> : (
          <Table>
            <caption className="sr-only">{t("retCohorts")}</caption>
            <THead><TR><TH>{t("retFirstVisit")}</TH><TH className="text-end">{t("retNew")}</TH><TH className="text-end">{t("retMonth", { n: 1 })}</TH><TH className="text-end">{t("retMonth", { n: 2 })}</TH><TH className="text-end">{t("retMonth", { n: 3 })}</TH></TR></THead>
            <TBody>{cohorts.map((c) => (
              <TR key={c.month}>
                <TD>{monthLabel(c.month)}</TD>
                <TD className="text-end tabular-nums">{c.size}</TD>
                {[c.m1, c.m2, c.m3].map((v, i) => <TD key={i} className="text-end tabular-nums">{v}<span className="block text-xs text-muted-foreground">{pctOf(v, c.size)}</span></TD>)}
              </TR>))}
            </TBody>
          </Table>
        )}
        <p className="border-t p-3 text-xs text-muted-foreground">{t("retFootnote")}</p>
      </Panel>
    </div>
  );
}
