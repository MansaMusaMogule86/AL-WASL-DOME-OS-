import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { AffiliateForm, COMMISSION_TONE, fmtDate, pct } from "@/components/affiliates/affiliate-ui";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, one, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";
import { affiliateOptions, commissionMonths, commissionTotals, expectedCommissions, listCommissions } from "@/modules/affiliates/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("affiliates"))("ledgerTitle") };
}

const STATUSES = ["pending", "approved", "paid", "rejected"] as const;

/** Commission ledger (D-058): created automatically when a referred booking is played; approved, rejected or adjusted here. */
export default async function CommissionLedgerPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "affiliates.read");
  const t = await getTranslations("affiliates");
  const sp = await searchParams;
  const status = (STATUSES as readonly string[]).includes(one(sp.status)) ? one(sp.status) : undefined;
  const affiliateId = UUID_RE.test(one(sp.affiliate)) ? one(sp.affiliate) : undefined;
  const month = /^\d{4}-\d{2}$/.test(one(sp.month)) ? one(sp.month) : undefined;
  const [rows, totals, expected, affiliates, months] = await Promise.all([
    listCommissions(actor, { status, affiliateId, month }), commissionTotals(actor), expectedCommissions(actor), affiliateOptions(actor), commissionMonths(actor),
  ]);
  const approve = can(actor, "commissions.approve");
  const m = (minor: string, cur = "AED") => formatMoney(money(BigInt(minor), isCurrencyCode(cur) ? cur : "AED"), locale);
  const qs = new URLSearchParams({ ...(status ? { status } : {}), ...(affiliateId ? { affiliate: affiliateId } : {}), ...(month ? { month } : {}) }).toString();
  const here = `app/affiliates/ledger${qs ? `?${qs}` : ""}`;
  const pendingIds = rows.filter((r) => r.status === "pending").map((r) => r.id);
  const pendingSum = rows.filter((r) => r.status === "pending").reduce((a, r) => a + BigInt(r.effectiveMinor), 0n);
  const expectedSum = expected.reduce((a, r) => a + BigInt(r.expectedMinor), 0n);
  const monthLabel = (mm: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-AE" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${mm}-15T00:00:00Z`));

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="commission-ledger">
      <PageHeader title={t("ledgerTitle")} subtitle={t("ledgerSubtitle")} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label={t("totPending", { n: totals.pending.count })}>{m(totals.pending.minor)}</StatTile>
        <StatTile label={t("totApproved", { n: totals.approved.count })}>{m(totals.approved.minor)}</StatTile>
        <StatTile label={t("totPaid", { n: totals.paid.count })} tone="success">{m(totals.paid.minor)}</StatTile>
        <StatTile label={t("totExpected", { n: expected.length })}>{m(expectedSum.toString())}</StatTile>
      </div>

      <Panel>
        <form method="get" action={`/${locale}/app/affiliates/ledger`} className="flex flex-wrap items-end gap-3 border-b p-3" aria-label={t("filter")}>
          <Field label={t("status")} htmlFor="lg-status">
            <Select id="lg-status" name="status" defaultValue={status ?? ""}>
              <option value="">{t("allStatuses")}</option>
              {STATUSES.map((s) => <option key={s} value={s}>{t(`commissionStatuses.${s}`)}</option>)}
            </Select>
          </Field>
          <Field label={t("affiliate")} htmlFor="lg-aff">
            <Select id="lg-aff" name="affiliate" defaultValue={affiliateId ?? ""}>
              <option value="">{t("allAffiliates")}</option>
              {affiliates.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </Field>
          <Field label={t("month")} htmlFor="lg-month">
            <Select id="lg-month" name="month" defaultValue={month ?? ""}>
              <option value="">{t("allMonths")}</option>
              {months.map((mm) => <option key={mm} value={mm}>{monthLabel(mm)}</option>)}
            </Select>
          </Field>
          <button type="submit" className={smallBtn}>{t("apply")}</button>
        </form>
        {approve && pendingIds.length > 0 ? (
          <AffiliateForm op="commission.approveAll" back={here} locale={locale} className="flex flex-wrap items-center gap-3 border-b bg-warning/5 p-3" label={t("approveAll")}>
            <input type="hidden" name="ids" value={pendingIds.join(",")} />
            <span className="text-sm">{t("pendingShown", { n: pendingIds.length, total: m(pendingSum.toString()) })}</span>
            <button type="submit" className={submitBtn}>{t("approveAll")}</button>
          </AffiliateForm>
        ) : null}
        {rows.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{status || affiliateId || month ? t("noMatchingCommissions") : t("noCommissions")}</p> : (
          <Table>
            <caption className="sr-only">{t("ledgerTitle")}</caption>
            <THead><TR><TH>{t("earned")}</TH><TH>{t("affiliate")}</TH><TH>{t("booking")}</TH><TH className="text-end">{t("bookingValue")}</TH><TH>{t("rule")}</TH><TH className="text-end">{t("commission")}</TH><TH>{t("status")}</TH>{approve ? <TH><span className="sr-only">{t("actions")}</span></TH> : null}</TR></THead>
            <TBody>{rows.map((c) => (
              <TR key={c.id} className={c.status === "rejected" ? "opacity-60" : undefined}>
                <TD className="whitespace-nowrap">{fmtDate(c.earnedOn, locale)}</TD>
                <TD>{c.affiliateName}{c.code ? <span className="block font-mono text-xs text-muted-foreground" dir="ltr">{c.code}</span> : null}</TD>
                <TD><span className="block font-mono text-xs" dir="ltr">{c.reference}</span><span className="block text-xs text-muted-foreground">{locale === "ar" && c.resourceAr ? c.resourceAr : c.resourceEn} · {fmtWhen(c.startsAt, locale)}</span></TD>
                <TD className="text-end tabular-nums">{m(c.bookingMinor, c.currency)}<span className="block text-xs text-muted-foreground">{t("exVat", { amount: m(c.baseMinor, c.currency) })}</span></TD>
                <TD>{c.ruleName}<span className="block text-xs text-muted-foreground">{c.ruleKind === "percentage" && c.rateBps ? pct(c.rateBps) : t("kinds.fixed")}</span></TD>
                <TD className="text-end font-semibold tabular-nums">{m(c.effectiveMinor, c.currency)}
                  {c.adjustmentsMinor !== "0" ? <span className="block text-xs font-normal text-muted-foreground">{t("adjustedFrom", { amount: m(c.amountMinor, c.currency) })}</span> : null}</TD>
                <TD><Badge tone={COMMISSION_TONE[c.status] ?? "neutral"} dot>{t(`commissionStatuses.${c.status}`)}</Badge>
                  {c.rejectedReason ? <span className="block max-w-48 text-xs text-muted-foreground">{c.rejectedReason}</span> : null}
                  {c.decidedBy && c.status !== "pending" ? <span className="block text-xs text-muted-foreground">{c.decidedBy}</span> : null}</TD>
                {approve ? (
                  <TD>
                    <div className="flex flex-wrap gap-1.5">
                      {c.status === "pending" ? (
                        <AffiliateForm op="commission.approve" back={here} locale={locale}>
                          <input type="hidden" name="commissionId" value={c.id} />
                          <button type="submit" className={smallBtn}>{t("approve")}</button>
                        </AffiliateForm>
                      ) : null}
                      {c.status === "pending" || c.status === "approved" ? (
                        <>
                          <MoreActions label={t("reject")}>
                            <AffiliateForm op="commission.reject" back={here} locale={locale} className="flex flex-wrap items-end gap-2" label={t("reject")}>
                              <input type="hidden" name="commissionId" value={c.id} />
                              <TextField id={`rj-${c.id.slice(0, 8)}`} name="reason" label={t("reason")} required maxLength={500} />
                              <button type="submit" className={smallBtn}>{t("rejectConfirm")}</button>
                            </AffiliateForm>
                          </MoreActions>
                          <MoreActions label={t("adjust")}>
                            <AffiliateForm op="commission.adjust" back={here} locale={locale} className="flex flex-wrap items-end gap-2" label={t("adjust")}>
                              <input type="hidden" name="commissionId" value={c.id} />
                              <TextField id={`aj-a-${c.id.slice(0, 8)}`} name="amount" label={t("adjustAmount")} hint={t("adjustHint")} required inputMode="decimal" />
                              <TextField id={`aj-r-${c.id.slice(0, 8)}`} name="reason" label={t("reason")} required maxLength={500} />
                              <button type="submit" className={smallBtn}>{t("adjustConfirm")}</button>
                            </AffiliateForm>
                          </MoreActions>
                        </>
                      ) : null}
                    </div>
                  </TD>
                ) : null}
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("expectedTitle")}</h2>
        {expected.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noExpected")}</p> : (
          <Table>
            <caption className="sr-only">{t("expectedTitle")}</caption>
            <THead><TR><TH>{t("booking")}</TH><TH>{t("affiliate")}</TH><TH>{t("bookingStatus")}</TH><TH className="text-end">{t("bookingValue")}</TH><TH className="text-end">{t("expected")}</TH></TR></THead>
            <TBody>{expected.map((e) => (
              <TR key={e.bookingId}>
                <TD><span className="block font-mono text-xs" dir="ltr">{e.reference}</span><span className="block text-xs text-muted-foreground">{fmtWhen(e.startsAt, locale)}</span></TD>
                <TD>{e.affiliateName}<span className="block font-mono text-xs text-muted-foreground" dir="ltr">{e.code}</span></TD>
                <TD>{t.has(`bookingStatuses.${e.status}`) ? t(`bookingStatuses.${e.status}`) : e.status}</TD>
                <TD className="text-end tabular-nums">{m(e.priceMinor)}</TD>
                <TD className="text-end tabular-nums text-muted-foreground">{m(e.expectedMinor)}</TD>
              </TR>))}
            </TBody>
          </Table>
        )}
        <p className="border-t p-3 text-xs text-muted-foreground">{t("expectedNote")}</p>
      </Panel>
    </div>
  );
}
