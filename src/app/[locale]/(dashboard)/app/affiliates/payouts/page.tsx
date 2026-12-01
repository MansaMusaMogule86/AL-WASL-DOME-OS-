import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { AffiliateForm, fmtDate, PAYOUT_TONE } from "@/components/affiliates/affiliate-ui";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { addDays, businessDateOf } from "@/lib/dates";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";
import { listPayouts, payableBalances } from "@/modules/affiliates/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("affiliates"))("payoutsTitle") };
}

const STATUSES = ["draft", "approved", "paid", "cancelled"] as const;

/** Affiliate payouts (D-058): monthly bundles of approved commissions, two approvers, then recorded as paid. */
export default async function PayoutsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "affiliates.read");
  const t = await getTranslations("affiliates");
  const sp = await searchParams;
  const status = (STATUSES as readonly string[]).includes(one(sp.status)) ? one(sp.status) : undefined;
  const [payouts, { balances, minPayoutMinor }] = await Promise.all([listPayouts(actor, status), payableBalances(actor)]);
  const request = can(actor, "payouts.request");
  const approve = can(actor, "payouts.approve");
  const m = (minor: string, cur = "AED") => formatMoney(money(BigInt(minor), isCurrencyCode(cur) ? cur : "AED"), locale);
  const today = businessDateOf(new Date());
  const lastMonthEnd = addDays(`${today.slice(0, 7)}-01` as typeof today, -1);
  const min = BigInt(minPayoutMinor);
  const ready = balances.filter((b) => BigInt(b.totalMinor) >= min && b.status === "active");
  const sum = (xs: { totalMinor: string }[]) => xs.reduce((a, x) => a + BigInt(x.totalMinor), 0n).toString();
  const awaiting = payouts.filter((p) => p.status === "draft" || p.status === "approved");
  const paidThisMonth = payouts.filter((p) => p.status === "paid" && p.paidOn?.startsWith(today.slice(0, 7)));

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="affiliate-payouts">
      <PageHeader title={t("payoutsTitle")} subtitle={t("payoutsSubtitle")} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label={t("readyToPay", { n: ready.length })}>{m(sum(ready))}</StatTile>
        <StatTile label={t("awaitingPayouts", { n: awaiting.length })}>{m(sum(awaiting))}</StatTile>
        <StatTile label={t("paidThisMonth", { n: paidThisMonth.length })} tone="success">{m(sum(paidThisMonth))}</StatTile>
      </div>

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-3">
          <h2 className="font-medium">{t("balancesTitle")}</h2>
          <span className="text-xs text-muted-foreground">{t("minimumIs", { amount: m(minPayoutMinor) })}</span>
        </div>
        {balances.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noBalances")}</p> : (
          <Table>
            <caption className="sr-only">{t("balancesTitle")}</caption>
            <THead><TR><TH>{t("affiliate")}</TH><TH className="text-end">{t("commissionsCount")}</TH><TH>{t("lastEarned")}</TH><TH className="text-end">{t("balance")}</TH>{request ? <TH><span className="sr-only">{t("actions")}</span></TH> : null}</TR></THead>
            <TBody>{balances.map((b) => {
              const below = BigInt(b.totalMinor) < min;
              return (
                <TR key={b.affiliateId}>
                  <TD className="font-medium">{b.name}<span className="block text-xs font-normal text-muted-foreground">{t(`payoutMethods.${b.payoutMethod}`)}</span></TD>
                  <TD className="text-end tabular-nums">{b.count}</TD>
                  <TD className="whitespace-nowrap">{fmtDate(b.lastEarned, locale)}</TD>
                  <TD className="text-end font-semibold tabular-nums">{m(b.totalMinor)}{below ? <span className="block text-xs font-normal text-muted-foreground">{t("rollsOver")}</span> : null}</TD>
                  {request ? (
                    <TD>
                      {b.status !== "active" ? <span className="text-xs text-muted-foreground">{t(`statuses.${b.status}`)}</span> : (
                        <AffiliateForm op="payout.create" back="app/affiliates/payouts" locale={locale}>
                          <input type="hidden" name="affiliateId" value={b.affiliateId} /><input type="hidden" name="periodEnd" value={today} />
                          <button type="submit" className={smallBtn} disabled={below} title={below ? t("rollsOver") : undefined}>{t("createPayout")}</button>
                        </AffiliateForm>
                      )}
                    </TD>
                  ) : null}
                </TR>
              );
            })}</TBody>
          </Table>
        )}
        {request ? (
          <AffiliateForm op="payout.prepareMonth" back="app/affiliates/payouts" locale={locale} className="flex flex-wrap items-end gap-3 border-t p-3" label={t("monthRun")}>
            <TextField id="pm-end" name="periodEnd" type="date" label={t("commissionsUpTo")} required defaultValue={lastMonthEnd} />
            <button type="submit" className={submitBtn}>{t("monthRun")}</button>
            <p className="basis-full text-xs text-muted-foreground">{t("monthRunHint")}</p>
          </AffiliateForm>
        ) : null}
      </Panel>

      <Panel>
        <form method="get" action={`/${locale}/app/affiliates/payouts`} className="flex flex-wrap items-end gap-3 border-b p-3" aria-label={t("filter")}>
          <h2 className="me-auto self-center font-medium">{t("payoutsList")}</h2>
          <Field label={t("status")} htmlFor="po-status">
            <Select id="po-status" name="status" defaultValue={status ?? ""}>
              <option value="">{t("allStatuses")}</option>
              {STATUSES.map((s) => <option key={s} value={s}>{t(`payoutStatuses.${s}`)}</option>)}
            </Select>
          </Field>
          <button type="submit" className={smallBtn}>{t("apply")}</button>
        </form>
        {payouts.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noPayouts")}</p> : (
          <Table>
            <caption className="sr-only">{t("payoutsList")}</caption>
            <THead><TR><TH>{t("payoutNumber")}</TH><TH>{t("affiliate")}</TH><TH>{t("upTo")}</TH><TH className="text-end">{t("commissionsCount")}</TH><TH className="text-end">{t("total")}</TH><TH>{t("status")}</TH></TR></THead>
            <TBody>{payouts.map((p) => (
              <TR key={p.id} className={p.status === "cancelled" ? "opacity-60" : undefined}>
                <TD className="font-mono text-xs"><Link className="underline-offset-2 hover:underline" href={`/${locale}/app/affiliates/payouts/${p.id}`} dir="ltr">{p.number}</Link></TD>
                <TD>{p.affiliateName}</TD>
                <TD className="whitespace-nowrap">{fmtDate(p.periodEnd, locale)}</TD>
                <TD className="text-end tabular-nums">{p.items}</TD>
                <TD className="text-end font-semibold tabular-nums">{m(p.totalMinor, p.currency)}</TD>
                <TD><Badge tone={PAYOUT_TONE[p.status] ?? "neutral"} dot>{t(`payoutStatuses.${p.status}`)}</Badge>
                  {p.status === "draft" ? <span className="block text-xs text-muted-foreground">{p.firstApprovedBy ? t("approvalsOne") : t("approvalsNone")}</span> : null}
                  {p.status === "paid" && p.paidOn ? <span className="block text-xs text-muted-foreground">{fmtDate(p.paidOn, locale)}</span> : null}</TD>
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>

      {approve ? (
        <Panel>
          <AffiliateForm op="payout.minimum" back="app/affiliates/payouts" locale={locale} className="flex flex-wrap items-end gap-3 p-3" label={t("minimumPayout")}>
            <TextField id="po-min" name="minimum" label={t("minimumPayout")} inputMode="decimal" defaultValue={(Number(minPayoutMinor) / 100).toFixed(2)} hint={t("minimumHint")} />
            <button type="submit" className={smallBtn}>{t("save")}</button>
          </AffiliateForm>
        </Panel>
      ) : null}
      <p className="text-xs text-muted-foreground">{t("payoutsFootnote")}</p>
    </div>
  );
}
