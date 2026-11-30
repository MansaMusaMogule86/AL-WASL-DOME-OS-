import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { BillingForm, BillingStatus, fmtDay, METHODS, Money, today } from "@/components/billing/billing-ui";
import { BookingNotice, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { PrintButton } from "@/components/sports/print-button";
import { dangerBtn, formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Field, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatMoney, money } from "@/lib/money";
import { getInvoice } from "@/modules/billing/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("billing"))("invoiceTitle") };
}

const major = (minor: string) => formatMoney(money(BigInt(minor), "AED"), "en").replace(/[^0-9.,]/g, "").replace(/,/g, "");

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "invoices.read");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const inv = await getInvoice(actor, id);
  if (!inv) notFound();
  const t = await getTranslations("billing");
  const sp = await searchParams;
  const here = `app/academies/invoices/${id}`;
  const isDraft = inv.status === "draft";
  const open = !isDraft && BigInt(inv.outstandingMinor) > 0n;
  const canIssue = can(actor, "invoices.issue");
  const canCollect = can(actor, "payments.collect");
  const canCredit = can(actor, "credit_notes.issue");
  const vatPct = inv.lines[0] ? inv.lines[0].vatRateBp / 100 : 0;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={`/${locale}/app/academies/invoices`} className="text-sm text-muted-foreground hover:text-foreground">← {t("invoicesTitle")}</Link>
        <div className="flex flex-wrap items-center gap-2">
          {!isDraft ? <PrintButton label={t("print")} /> : null}
          <Link href={`/${locale}/app/academies/balances`} className={smallBtn}>{t("balancesTitle")}</Link>
        </div>
      </div>
      <div className="print:hidden"><BookingNotice sp={sp} /></div>
      {inv.isDemo ? <p className="rounded-control border border-warning/40 bg-warning/10 p-2 text-xs print:border-black">{t("demoBanner")}</p> : null}

      {/* The document itself (prints on its own) */}
      <Panel className="grid gap-5 p-5 print:border-0 print:p-0 print:shadow-none" aria-labelledby="inv-title">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="grid gap-1">
            <h1 id="inv-title" className="text-2xl font-semibold">{isDraft ? t("draftInvoice") : t("taxInvoice")}</h1>
            <p className="text-sm font-medium" dir="ltr">{inv.number ?? t("draftLabel")}</p>
            <BillingStatus status={inv.status} />
          </div>
          <div className="grid gap-0.5 text-end text-sm">
            <span className="font-semibold">{locale === "ar" && inv.supplierNameAr ? inv.supplierNameAr : inv.supplierName}</span>
            <span className="text-muted-foreground">{t("trn")}: <span dir="ltr">{inv.supplierTrn ?? t("trnMissing")}</span></span>
          </div>
        </div>

        <dl className="grid gap-3 text-sm sm:grid-cols-4">
          <div><dt className="text-xs text-muted-foreground">{t("billTo")}</dt><dd className="font-medium">{inv.billToName ?? (locale === "ar" && inv.academyAr ? inv.academyAr : inv.academyEn)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">{t("issued")}</dt><dd>{fmtDay(inv.issueDate, locale)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">{t("due")}</dt><dd>{fmtDay(inv.dueDate, locale)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">{t("period")}</dt><dd>{inv.periodStart ? `${fmtDay(inv.periodStart, locale)} – ${fmtDay(inv.periodEnd, locale)}` : "—"}</dd></div>
          {inv.contractReference ? <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">{t("contract")}</dt><dd>{inv.contractReference} · {inv.contractTitle}</dd></div> : null}
        </dl>

        <Table>
          <caption className="sr-only">{t("lines")}</caption>
          <THead><TR><TH>{t("description")}</TH><TH className="text-end">{t("qty")}</TH><TH className="text-end">{t("unitPrice")}</TH><TH className="text-end">{t("vat")}</TH><TH className="text-end">{t("lineTotal")}</TH>{isDraft && canIssue ? <TH className="print:hidden"><span className="sr-only">{t("actions")}</span></TH> : null}</TR></THead>
          <TBody>
            {inv.lines.length === 0 ? <TR><TD colSpan={6} className="text-muted-foreground">{t("noLines")}</TD></TR> : inv.lines.map((l) => (
              <TR key={l.id}>
                <TD>{l.description}</TD>
                <TD className="text-end tabular-nums">{l.quantity}</TD>
                <TD className="text-end"><Money minor={l.unitPriceMinor} locale={locale} /></TD>
                <TD className="text-end"><Money minor={l.vatMinor} locale={locale} /> <span className="text-xs text-muted-foreground">({l.vatRateBp / 100}%)</span></TD>
                <TD className="text-end"><Money minor={l.totalMinor} locale={locale} /></TD>
                {isDraft && canIssue ? <TD className="print:hidden">
                  <BillingForm op="invoice.line.remove" back={here} locale={locale} label={t("removeLine")}>
                    <input type="hidden" name="invoiceId" value={id} /><input type="hidden" name="lineId" value={l.id} />
                    <button type="submit" className={smallBtn}>{t("removeLine")}</button>
                  </BillingForm>
                </TD> : null}
              </TR>
            ))}
          </TBody>
        </Table>

        <dl className="ms-auto grid w-full max-w-xs gap-1 text-sm">
          <div className="flex justify-between gap-4"><dt>{t("subtotal")}</dt><dd><Money minor={inv.subtotalMinor} locale={locale} /></dd></div>
          <div className="flex justify-between gap-4"><dt>{t("vatTotal", { pct: vatPct })}</dt><dd><Money minor={inv.vatMinor} locale={locale} /></dd></div>
          <div className="flex justify-between gap-4 border-t pt-1 text-base font-semibold"><dt>{t("total")}</dt><dd><Money minor={inv.totalMinor} locale={locale} /></dd></div>
          {!isDraft ? <>
            {BigInt(inv.creditedMinor) > 0n ? <div className="flex justify-between gap-4 text-muted-foreground"><dt>{t("credited")}</dt><dd>−<Money minor={inv.creditedMinor} locale={locale} /></dd></div> : null}
            <div className="flex justify-between gap-4 text-muted-foreground"><dt>{t("paid")}</dt><dd>−<Money minor={inv.paidMinor} locale={locale} /></dd></div>
            <div className="flex justify-between gap-4 border-t pt-1 font-semibold"><dt>{t("outstanding")}</dt><dd><Money minor={inv.outstandingMinor} locale={locale} /></dd></div>
          </> : null}
        </dl>
        {inv.notes ? <p className="whitespace-pre-line text-sm text-muted-foreground">{inv.notes}</p> : null}
        <p className="text-xs text-muted-foreground">{t("vatReviewNote")}</p>
      </Panel>

      {/* Draft editing */}
      {isDraft && canIssue ? (
        <Panel className="grid gap-4 p-3 print:hidden">
          <BillingForm op="invoice.line.add" back={here} locale={locale} className="grid gap-3" label={t("addLine")}>
            <h2 className="font-medium">{t("addLine")}</h2>
            <input type="hidden" name="invoiceId" value={id} />
            <div className={formGrid}>
              <TextField id="al-desc" name="description" label={t("description")} required maxLength={300} className="sm:col-span-2" />
              <TextField id="al-qty" name="quantity" type="number" min={1} max={10000} label={t("qty")} required defaultValue={1} />
              <TextField id="al-price" name="unitPrice" label={t("unitPriceExVat")} required placeholder="0.00" dir="ltr" />
            </div>
            <div><button type="submit" className={smallBtn}>{t("addLine")}</button></div>
          </BillingForm>
          <BillingForm op="invoice.update" back={here} locale={locale} className="grid gap-3 border-t pt-3" label={t("draftDetails")}>
            <input type="hidden" name="invoiceId" value={id} />
            <div className={formGrid}>
              <TextField id="ud-due" name="dueDate" type="date" label={t("due")} required defaultValue={inv.dueDate} />
              <TextField id="ud-notes" name="notes" label={t("notes")} maxLength={2000} defaultValue={inv.notes ?? ""} className="sm:col-span-3" />
            </div>
            <div><button type="submit" className={smallBtn}>{t("saveDraft")}</button></div>
          </BillingForm>
          <div className="flex flex-wrap items-center gap-3 border-t pt-3">
            <BillingForm op="invoice.issue" back={here} locale={locale} label={t("issueInvoice")}>
              <input type="hidden" name="invoiceId" value={id} />
              <button type="submit" className={submitBtn}>{t("issueInvoice")}</button>
            </BillingForm>
            <MoreActions label={t("discardDraft")}>
              <BillingForm op="invoice.discard" back={here} locale={locale} label={t("discardDraft")}>
                <input type="hidden" name="invoiceId" value={id} />
                <button type="submit" className={dangerBtn}>{t("confirmDiscard")}</button>
              </BillingForm>
            </MoreActions>
            <span className="text-xs text-muted-foreground">{t("issueHint")}</span>
          </div>
        </Panel>
      ) : null}

      {/* Payments & credits */}
      {!isDraft ? (
        <Panel className="grid gap-4 p-3 print:hidden">
          <h2 className="font-medium">{t("paymentsOnInvoice")}</h2>
          {inv.allocations.length === 0 ? <p className="text-sm text-muted-foreground">{t("noPaymentsYet")}</p> : (
            <Table>
              <caption className="sr-only">{t("paymentsOnInvoice")}</caption>
              <THead><TR><TH>{t("receipt")}</TH><TH>{t("received")}</TH><TH>{t("method")}</TH><TH>{t("amount")}</TH><TH>{t("statusLabel")}</TH></TR></THead>
              <TBody>{inv.allocations.map((a) => (
                <TR key={a.id} className={a.status === "reversed" ? "opacity-60" : undefined}>
                  <TD>{a.receiptNumber}{a.reference ? <span className="block text-xs text-muted-foreground">{a.reference}</span> : null}</TD>
                  <TD>{fmtDay(a.receivedOn, locale)}</TD><TD>{t(`methods.${a.method}`)}</TD>
                  <TD><Money minor={a.amountMinor} locale={locale} /></TD><TD><BillingStatus status={a.status} /></TD>
                </TR>))}
              </TBody>
            </Table>
          )}
          {inv.credits.length > 0 ? (
            <Table>
              <caption className="text-start text-sm font-medium">{t("creditNotes")}</caption>
              <THead><TR><TH>{t("number")}</TH><TH>{t("issued")}</TH><TH>{t("reason")}</TH><TH>{t("amount")}</TH></TR></THead>
              <TBody>{inv.credits.map((c) => (
                <TR key={c.id}><TD>{c.number}</TD><TD>{fmtDay(c.issueDate, locale)}</TD><TD>{c.reason}</TD><TD><Money minor={c.totalMinor} locale={locale} /></TD></TR>))}
              </TBody>
            </Table>
          ) : null}

          {open && canCollect ? (
            <BillingForm op="payment.record" back={here} locale={locale} className="grid gap-3 border-t pt-3" label={t("recordPayment")}>
              <h3 className="text-sm font-medium">{t("recordPayment")}</h3>
              <input type="hidden" name="academyId" value={inv.academyId} /><input type="hidden" name="invoiceId" value={id} />
              <div className={formGrid}>
                <TextField id="ip-amount" name="amount" label={t("amountAed")} required dir="ltr" defaultValue={major(inv.outstandingMinor)} />
                <Field label={t("method")} htmlFor="ip-method">
                  <Select id="ip-method" name="method" defaultValue="bank_transfer">{METHODS.map((m) => <option key={m} value={m}>{t(`methods.${m}`)}</option>)}</Select>
                </Field>
                <TextField id="ip-date" name="receivedOn" type="date" label={t("received")} required defaultValue={today()} />
                <TextField id="ip-ref" name="reference" label={t("reference")} maxLength={120} hint={t("referenceHint")} />
              </div>
              <div><button type="submit" className={submitBtn}>{t("recordPayment")}</button></div>
            </BillingForm>
          ) : null}

          {open && canCollect && inv.unallocatedPayments.length > 0 ? (
            <div className="grid gap-2 border-t pt-3">
              <h3 className="text-sm font-medium">{t("applyUnallocated")}</h3>
              {inv.unallocatedPayments.map((p) => (
                <BillingForm key={p.id} op="payment.allocate" back={here} locale={locale} className="flex flex-wrap items-center gap-3 text-sm" label={t("apply")}>
                  <input type="hidden" name="invoiceId" value={id} /><input type="hidden" name="paymentId" value={p.id} />
                  <span>{p.receiptNumber} · {fmtDay(p.receivedOn, locale)} · {t(`methods.${p.method}`)} · {t("left")}: <Money minor={p.leftMinor} locale={locale} /></span>
                  <button type="submit" className={smallBtn}>{t("apply")}</button>
                </BillingForm>
              ))}
            </div>
          ) : null}

          {open && canCredit ? (
            <MoreActions label={t("issueCreditNote")}>
              <BillingForm op="credit.issue" back={here} locale={locale} className="flex flex-wrap items-end gap-3" label={t("issueCreditNote")}>
                <input type="hidden" name="invoiceId" value={id} />
                <TextField id="cn-amount" name="amount" label={t("creditAmount")} required dir="ltr" placeholder="0.00" />
                <TextField id="cn-reason" name="reason" label={t("reason")} required maxLength={500} />
                <button type="submit" className={smallBtn}>{t("issueCreditNote")}</button>
              </BillingForm>
              <p className="w-full text-xs text-muted-foreground">{t("creditHint")}</p>
            </MoreActions>
          ) : null}
        </Panel>
      ) : null}
    </div>
  );
}
