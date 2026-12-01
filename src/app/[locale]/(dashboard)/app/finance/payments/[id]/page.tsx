import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { FinanceForm } from "@/components/finance/finance-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { PrintButton } from "@/components/sports/print-button";
import { smallBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Panel } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatMoney, money } from "@/lib/money";
import { bookingBalance, getPayment } from "@/modules/finance/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("finance"))("receiptTitle") };
}

/** A payment receipt (printable). Reversal keeps the receipt and marks it reversed. */
export default async function ReceiptPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "invoices.read");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const sp = await searchParams;
  const t = await getTranslations("finance");
  const tb = await getTranslations("billing");
  const p = await getPayment(actor, id);
  if (!p) notFound();
  const bal = p.bookingReference ? await bookingBalance(actor, p.bookingReference) : null;
  const fmt = (minor: string) => formatMoney(money(BigInt(minor), "AED"), locale);
  const venue = locale === "ar" ? actor.organization.displayNameAr : actor.organization.displayNameEn;

  return (
    <div className="grid w-full min-w-0 max-w-2xl grid-cols-[minmax(0,1fr)] gap-4" data-tour="receipt">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link className="text-sm underline-offset-2 hover:underline" href={`/${locale}/app/finance/payments`}>← {t("payTitle")}</Link>
        <div className="flex gap-2">
          <PrintButton label={tb("print")} />
          {p.status === "recorded" && can(actor, "refunds.issue") ? (
            <Link className={smallBtn} href={`/${locale}/app/finance/refunds?receipt=${p.receiptNumber}`}>{t("refundThis")}</Link>) : null}
          {bal && bal.balanceMinor !== "0" && can(actor, "payments.collect") && p.status === "recorded" ? (
            <Link className={smallBtn} href={`/${locale}/app/finance/payments?ref=${bal.reference}`}>{t("collectRest", { amount: fmt(bal.balanceMinor) })}</Link>
          ) : null}
        </div>
      </div>
      <BookingNotice sp={sp} />
      <Panel>
        <div className="grid gap-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-lg font-semibold">{venue}</p>
              <p className="text-sm text-muted-foreground">{t("receiptTitle")}</p>
            </div>
            <div className="text-end">
              <p className="font-mono text-lg font-semibold" dir="ltr">{p.receiptNumber}</p>
              {p.status === "reversed" ? <Badge tone="danger">{t("reversed")}</Badge> : <Badge tone="success" dot>{t("recorded")}</Badge>}
            </div>
          </div>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-xs text-muted-foreground">{tb("received")}</dt><dd>{p.receivedOn}</dd></div>
            <div><dt className="text-xs text-muted-foreground">{tb("method")}</dt><dd>{tb(`methods.${p.method}`)}{p.reference ? <span dir="ltr"> · {p.reference}</span> : null}</dd></div>
            <div><dt className="text-xs text-muted-foreground">{t("payer")}</dt><dd>{p.payerName ?? "—"}{p.phone ? <span className="block text-xs text-muted-foreground" dir="ltr">{p.phone}</span> : null}</dd></div>
            <div><dt className="text-xs text-muted-foreground">{p.payerKind === "booking" ? t("booking") : p.payerKind === "sale" ? t("sale") : t("academy")}</dt>
              <dd>{p.payerKind === "sale" ? <span className="font-mono" dir="ltr">{p.saleNumber}</span> : bal ? <><span className="font-mono" dir="ltr">{bal.reference}</span><span className="block text-xs text-muted-foreground">{locale === "ar" ? bal.resourceAr : bal.resourceEn} · {fmtWhen(bal.start, locale)}</span></> : "—"}</dd></div>
          </dl>
          <div className="flex items-baseline justify-between border-t pt-3">
            <span className="text-sm">{t("amountReceived")}</span>
            <span className="text-2xl font-semibold tabular-nums">{fmt(p.amountMinor)}</span>
          </div>
          {bal ? <p className="text-sm text-muted-foreground">{t("priceLine", { price: fmt(bal.priceMinor), paid: fmt(bal.paidMinor), balance: fmt(bal.balanceMinor) })}</p> : null}
          {p.notes ? <p className="text-sm">{p.notes}</p> : null}
          {p.status === "reversed" ? <p className="text-sm text-danger">{t("reversedBecause", { reason: p.reversedReason ?? "", when: p.reversedAt ? fmtWhen(p.reversedAt, locale) : "" })}</p> : null}
          <p className="text-xs text-muted-foreground">{t("receiptNote", { who: p.staffName ?? "—", when: fmtWhen(p.createdAt, locale) })}</p>
        </div>
      </Panel>
      {p.status === "recorded" && can(actor, "invoices.issue") ? (
        <div className="print:hidden">
          <MoreActions label={tb("reverse")}>
            <FinanceForm op="pay.reverse" back={`app/finance/payments/${p.id}`} locale={locale} className="flex flex-wrap items-end gap-2" label={tb("reverse")}>
              <input type="hidden" name="paymentId" value={p.id} />
              <TextField id="rv-reason" name="reason" label={tb("reason")} required maxLength={500} />
              <button type="submit" className={smallBtn}>{tb("confirmReverse")}</button>
            </FinanceForm>
          </MoreActions>
        </div>
      ) : null}
    </div>
  );
}
