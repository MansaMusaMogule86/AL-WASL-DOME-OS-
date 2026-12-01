import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { BillingStatus } from "@/components/billing/billing-ui";
import { BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { FinanceForm } from "@/components/finance/finance-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { PrintButton } from "@/components/sports/print-button";
import { smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatMoney, money } from "@/lib/money";
import { getBookingInvoice } from "@/modules/finance/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("finance"))("taxInvoice") };
}

/** A booking (customer) tax invoice: draft → issued (numbered, immutable); payments applied; credit notes for corrections. */
export default async function BookingInvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "invoices.read");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const sp = await searchParams;
  const t = await getTranslations("finance");
  const tb = await getTranslations("billing");
  const inv = await getBookingInvoice(actor, id);
  if (!inv) notFound();
  const fmt = (minor: string) => formatMoney(money(BigInt(minor), "AED"), locale);
  const draft = inv.status === "draft";
  const back = `app/finance/invoices/${inv.id}`;
  const pct = (bp: number) => `${bp / 100}%`;

  return (
    <div className="grid w-full min-w-0 max-w-3xl grid-cols-[minmax(0,1fr)] gap-4" data-tour="booking-invoice">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link className="text-sm underline-offset-2 hover:underline" href={`/${locale}/app/finance/invoices`}>← {t("invTitle")}</Link>
        <div className="flex flex-wrap gap-2">
          {!draft ? <PrintButton label={tb("print")} /> : null}
          {!draft && inv.outstandingMinor !== "0" && can(actor, "payments.collect") ? (
            <Link className={smallBtn} href={`/${locale}/app/finance/payments?ref=${inv.bookingReference}`}>{t("collectRest", { amount: fmt(inv.outstandingMinor) })}</Link>) : null}
        </div>
      </div>
      <BookingNotice sp={sp} />
      <Panel>
        <div className="grid gap-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-lg font-semibold">{locale === "ar" && inv.supplierNameAr ? inv.supplierNameAr : inv.supplierName}</p>
              <p className="text-xs text-muted-foreground">{inv.supplierTrn ? `${tb("trn")}: ${inv.supplierTrn}` : tb("trnMissing")}</p>
            </div>
            <div className="text-end">
              <p className="text-sm font-medium">{draft ? tb("draftInvoice") : tb("taxInvoice")}</p>
              <p className="font-mono text-lg font-semibold" dir="ltr">{inv.number ?? "—"}</p>
              <BillingStatus status={inv.displayStatus} />
            </div>
          </div>
          <dl className="grid gap-2 text-sm sm:grid-cols-3">
            <div><dt className="text-xs text-muted-foreground">{t("billTo")}</dt><dd>{inv.billToName ?? "—"}{inv.billToTrn ? <span className="block text-xs" dir="ltr">{tb("trn")}: {inv.billToTrn}</span> : null}
              {inv.phone ? <span className="block text-xs text-muted-foreground" dir="ltr">{inv.phone}</span> : null}</dd></div>
            <div><dt className="text-xs text-muted-foreground">{tb("issued")}</dt><dd>{inv.issueDate ?? "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">{t("booking")}</dt><dd className="font-mono" dir="ltr">{inv.bookingReference}</dd></div>
          </dl>
          <Table>
            <caption className="sr-only">{tb("lines")}</caption>
            <THead><TR><TH>{tb("description")}</TH><TH className="text-end">{tb("qty")}</TH><TH className="text-end">{t("net")}</TH><TH className="text-end">{tb("vat")}</TH><TH className="text-end">{tb("lineTotal")}</TH></TR></THead>
            <TBody>{inv.lines.map((l) => (
              <TR key={l.id}>
                <TD className="text-sm">{l.description}{l.vatInclusive ? <span className="block text-xs text-muted-foreground">{t("vatIncluded", { rate: pct(l.vatRateBp) })}</span> : null}</TD>
                <TD className="text-end tabular-nums">{l.quantity}</TD>
                <TD className="text-end tabular-nums">{fmt(l.netMinor)}</TD>
                <TD className="text-end tabular-nums">{fmt(l.vatMinor)} <span className="text-xs text-muted-foreground">({pct(l.vatRateBp)})</span></TD>
                <TD className="text-end font-semibold tabular-nums">{fmt(l.totalMinor)}</TD>
              </TR>))}
            </TBody>
          </Table>
          <dl className="ms-auto grid w-full max-w-xs gap-1 text-sm">
            <div className="flex justify-between"><dt>{tb("subtotal")}</dt><dd className="tabular-nums">{fmt(inv.subtotalMinor)}</dd></div>
            <div className="flex justify-between"><dt>{tb("vatTotal", { pct: (inv.lines[0]?.vatRateBp ?? 0) / 100 })}</dt><dd className="tabular-nums">{fmt(inv.vatMinor)}</dd></div>
            <div className="flex justify-between border-t pt-1 font-semibold"><dt>{tb("total")}</dt><dd className="tabular-nums">{fmt(inv.totalMinor)}</dd></div>
            {!draft ? <>
              <div className="flex justify-between text-muted-foreground"><dt>{tb("paid")}</dt><dd className="tabular-nums">−{fmt(inv.paidMinor)}</dd></div>
              {inv.creditedMinor !== "0" ? <div className="flex justify-between text-muted-foreground"><dt>{tb("credited")}</dt><dd className="tabular-nums">−{fmt(inv.creditedMinor)}</dd></div> : null}
              <div className="flex justify-between font-semibold"><dt>{tb("outstanding")}</dt><dd className="tabular-nums">{fmt(inv.outstandingMinor)}</dd></div>
            </> : null}
          </dl>
          {inv.notes ? <p className="text-sm">{inv.notes}</p> : null}
          <p className="text-xs text-muted-foreground">{tb("vatReviewNote")}</p>
        </div>
      </Panel>

      {draft && can(actor, "invoices.issue") ? (
        <div className="flex flex-wrap gap-2 print:hidden">
          <FinanceForm op="inv.issue" back={back} locale={locale}><input type="hidden" name="invoiceId" value={inv.id} />
            <button type="submit" className={submitBtn}>{tb("issueInvoice")}</button></FinanceForm>
          <FinanceForm op="inv.discard" back={back} locale={locale}><input type="hidden" name="invoiceId" value={inv.id} />
            <button type="submit" className={smallBtn}>{tb("discardDraft")}</button></FinanceForm>
          <p className="w-full text-xs text-muted-foreground">{tb("issueHint")}</p>
        </div>
      ) : null}

      {!draft ? (
        <Panel className="print:hidden">
          <h2 className="border-b p-3 font-medium">{tb("paymentsOnInvoice")}</h2>
          {inv.allocations.length === 0 ? <p className="p-3 text-sm text-muted-foreground">{tb("noPaymentsYet")}</p> : (
            <ul className="divide-y text-sm">{inv.allocations.map((a, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 p-3">
                <Link className="font-mono underline-offset-2 hover:underline" dir="ltr" href={`/${locale}/app/finance/payments/${a.paymentId}`}>{a.receiptNumber}</Link>
                <span className="text-muted-foreground">{a.receivedOn} · {tb(`methods.${a.method}`)}{a.status === "reversed" ? ` · ${t("reversed")}` : ""}</span>
                <span className="tabular-nums">{fmt(a.amountMinor)}</span>
              </li>))}
            </ul>
          )}
          {inv.credits.length ? (
            <ul className="divide-y border-t text-sm">{inv.credits.map((c) => (
              <li key={c.id} className="flex flex-wrap justify-between gap-2 p-3"><span className="font-mono" dir="ltr">{c.number}</span>
                <span className="text-muted-foreground">{c.issueDate} · {c.reason}</span><span className="tabular-nums">−{fmt(c.totalMinor)}</span></li>))}
            </ul>
          ) : null}
          {can(actor, "credit_notes.issue") && inv.outstandingMinor !== "0" ? (
            <div className="border-t p-3">
              <MoreActions label={t("issueCredit")}>
                <FinanceForm op="inv.credit" back={back} locale={locale} className="flex flex-wrap items-end gap-2" label={t("issueCredit")}>
                  <input type="hidden" name="invoiceId" value={inv.id} />
                  <TextField id="cn-amt" name="amount" label={t("amountAed")} required inputMode="decimal" />
                  <TextField id="cn-reason" name="reason" label={tb("reason")} required maxLength={500} />
                  <button type="submit" className={smallBtn}>{t("issueCredit")}</button>
                </FinanceForm>
              </MoreActions>
              <p className="mt-2 text-xs text-muted-foreground">{t("creditHint")}</p>
            </div>
          ) : null}
        </Panel>
      ) : null}
    </div>
  );
}
