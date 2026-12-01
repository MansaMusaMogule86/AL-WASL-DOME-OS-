import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { FinanceForm, METHODS } from "@/components/finance/finance-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatMoney, money } from "@/lib/money";
import { listRefunds, refundablePayment, refundTotals } from "@/modules/finance/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("finance"))("refTitle") };
}

/** Refunds (D-060): money given back against a payment; large refunds need a second person; invoices get a credit note. */
export default async function RefundsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "invoices.read");
  const t = await getTranslations("finance");
  const tb = await getTranslations("billing");
  const sp = await searchParams;
  const issue = can(actor, "refunds.issue");
  const approve = can(actor, "refunds.approve");
  const rc = one(sp.receipt).trim().toUpperCase();
  const [totals, refunds, payment] = await Promise.all([refundTotals(actor), listRefunds(actor),
    issue && /^[A-Z0-9-]{1,12}-[0-9]{4}-[0-9]{5}$/.test(rc) ? refundablePayment(actor, rc) : Promise.resolve(null)]);
  const fmt = (minor: string) => formatMoney(money(BigInt(minor), "AED"), locale);
  const major = (minor: string) => (Number(minor) / 100).toFixed(2);
  const pending = refunds.filter((r) => r.status === "pending_approval");
  const tone = { completed: "success", pending_approval: "warning", rejected: "neutral" } as const;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="refunds">
      <PageHeader title={t("refTitle")} subtitle={t("refSubtitle")} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-4">
        <StatTile label={t("refMonth")}>{fmt(totals.monthMinor)}</StatTile>
        <StatTile label={t("refCountMonth")}>{totals.countMonth}</StatTile>
        <StatTile label={t("refPending")} tone={totals.pending ? "danger" : undefined}>{totals.pending}</StatTile>
        <StatTile label={t("refThreshold")}>{fmt(totals.thresholdMinor)}</StatTile>
      </div>

      {pending.length ? (
        <Panel>
          <h2 className="border-b p-3 font-medium">{t("refAwaiting", { n: pending.length })}</h2>
          <ul className="divide-y">{pending.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 p-3">
              <div className="min-w-0 text-sm">
                <p><span className="font-mono" dir="ltr">{r.number}</span> · <span className="font-semibold">{fmt(r.amountMinor)}</span> · {tb(`methods.${r.method}`)}</p>
                <p className="text-muted-foreground">{r.payer ?? "—"} · <Link className="font-mono underline-offset-2 hover:underline" dir="ltr" href={`/${locale}/app/finance/payments/${r.paymentId}`}>{r.receiptNumber}</Link>{r.bookingReference ? <> · <span dir="ltr">{r.bookingReference}</span></> : null}</p>
                <p>{r.reason}</p>
                <p className="text-xs text-muted-foreground">{t("refRequestedBy", { who: r.requestedBy ?? "—", when: fmtWhen(r.requestedAt, locale) })}</p>
              </div>
              {approve && r.requestedById !== actor.userId ? (
                <div className="flex flex-wrap items-end gap-2">
                  <FinanceForm op="refund.decide" back="app/finance/refunds" locale={locale}>
                    <input type="hidden" name="refundId" value={r.id} /><input type="hidden" name="approve" value="1" />
                    <button type="submit" className={submitBtn}>{t("refApprove")}</button>
                  </FinanceForm>
                  <MoreActions label={t("refReject")}>
                    <FinanceForm op="refund.decide" back="app/finance/refunds" locale={locale} className="flex flex-wrap items-end gap-2" label={t("refReject")}>
                      <input type="hidden" name="refundId" value={r.id} /><input type="hidden" name="approve" value="0" />
                      <TextField id={`rj-${r.id.slice(0, 8)}`} name="note" label={tb("reason")} required maxLength={500} />
                      <button type="submit" className={smallBtn}>{t("refReject")}</button>
                    </FinanceForm>
                  </MoreActions>
                </div>
              ) : <Badge tone="warning">{approve ? t("refOtherApprover") : t("refWaiting")}</Badge>}
            </li>))}
          </ul>
        </Panel>
      ) : null}

      {issue ? (
        <Panel>
          <div className="grid gap-3 p-3">
            <h2 className="font-medium">{t("refNew")}</h2>
            <form className="flex flex-wrap items-end gap-2" action={`/${locale}/app/finance/refunds`}>
              <TextField id="rf-find" name="receipt" label={tb("receipt")} dir="ltr" maxLength={20} defaultValue={rc} placeholder="RCT-2026-00001" />
              <button type="submit" className={smallBtn}>{t("refFind")}</button>
            </form>
            {rc && !payment ? <p className="text-sm text-danger">{t("refNotFound")}</p> : null}
            {payment ? (
              payment.status !== "recorded" || payment.leftMinor === "0" ? <p className="text-sm text-muted-foreground">{t("refNothingLeft")}</p> : (
                <FinanceForm op="refund.request" back={`app/finance/refunds?receipt=${payment.receiptNumber}`} locale={locale} className="grid gap-3" label={t("refNew")}>
                  <input type="hidden" name="receipt" value={payment.receiptNumber} />
                  <p className="rounded-control bg-muted/40 p-2 text-sm">{payment.payer ?? "—"} · <span dir="ltr">{payment.bookingReference ?? ""}</span> · {payment.receivedOn} · {tb(`methods.${payment.method}`)}
                    <span className="block">{t("refLeftLine", { paid: fmt(payment.amountMinor), left: fmt(payment.leftMinor) })}</span></p>
                  <div className={formGrid}>
                    <TextField id="rf-amt" name="amount" label={t("amountAed")} required inputMode="decimal" defaultValue={major(payment.leftMinor)} />
                    <Field label={t("refHow")} htmlFor="rf-m">
                      <Select id="rf-m" name="method" defaultValue={payment.method}>{METHODS.map((x) => <option key={x} value={x}>{tb(`methods.${x}`)}</option>)}</Select>
                    </Field>
                    <TextField id="rf-reason" name="reason" label={tb("reason")} required maxLength={500} placeholder={t("refReasonPh")} />
                  </div>
                  <p className="text-xs text-muted-foreground">{t("refApprovalHint", { amount: fmt(totals.thresholdMinor) })}</p>
                  <div><button type="submit" className={submitBtn}>{t("refRecord")}</button></div>
                </FinanceForm>
              )
            ) : !rc ? <p className="text-xs text-muted-foreground">{t("refFindHint")}</p> : null}
          </div>
        </Panel>
      ) : null}

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("refAll")}</h2>
        {refunds.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("refNone")}</p> : (
          <Table>
            <caption className="sr-only">{t("refAll")}</caption>
            <THead><TR><TH>{t("refNumber")}</TH><TH>{t("when")}</TH><TH>{t("payer")}</TH><TH>{t("refHow")}</TH><TH className="text-end">{tb("amount")}</TH><TH>{tb("reason")}</TH><TH>{t("status")}</TH></TR></THead>
            <TBody>{refunds.map((r) => (
              <TR key={r.id} className={r.status === "rejected" ? "opacity-60" : undefined}>
                <TD className="font-mono text-xs" dir="ltr">{r.number}<span className="block text-muted-foreground">{r.receiptNumber}</span></TD>
                <TD className="whitespace-nowrap text-xs">{fmtWhen(r.decidedAt ?? r.requestedAt, locale)}<span className="block text-muted-foreground">{r.decidedBy ?? r.requestedBy}</span></TD>
                <TD>{r.payer ?? "—"}{r.bookingReference ? <span className="block font-mono text-xs text-muted-foreground" dir="ltr">{r.bookingReference}</span> : null}</TD>
                <TD className="text-xs">{tb(`methods.${r.method}`)}</TD>
                <TD className="text-end font-semibold tabular-nums">{fmt(r.amountMinor)}</TD>
                <TD className="max-w-xs text-xs">{r.reason}{r.creditNote ? <span className="block text-muted-foreground">{t("refCredit", { n: r.creditNote })}</span> : null}
                  {r.decisionNote ? <span className="block text-muted-foreground">{r.decisionNote}</span> : null}</TD>
                <TD><Badge tone={tone[r.status as keyof typeof tone] ?? "neutral"} dot>{t(`refStatus.${r.status}`)}</Badge></TD>
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>

      {approve && can(actor, "invoices.issue") ? (
        <Panel>
          <FinanceForm op="refund.threshold" back="app/finance/refunds" locale={locale} className="flex flex-wrap items-end gap-2 p-3" label={t("refThreshold")}>
            <TextField id="rf-th" name="threshold" label={t("refThresholdLabel")} hint={t("refThresholdHint")} inputMode="decimal" defaultValue={major(totals.thresholdMinor)} />
            <button type="submit" className={smallBtn}>{t("save")}</button>
          </FinanceForm>
        </Panel>
      ) : null}
      <p className="text-xs text-muted-foreground">{t("refFootnote")}</p>
    </div>
  );
}
