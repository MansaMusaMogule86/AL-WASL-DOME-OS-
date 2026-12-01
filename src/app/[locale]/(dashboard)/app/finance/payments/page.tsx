import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { FinanceForm, METHODS } from "@/components/finance/finance-ui";
import { formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { bookingBalance, bookingsToCollect, listAllPayments, paymentTotals } from "@/modules/finance/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("finance"))("payTitle") };
}

/** Payments (D-060): take booking payments at the desk (no provider), see every receipt, reverse mistakes. */
export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "invoices.read");
  const t = await getTranslations("finance");
  const tb = await getTranslations("billing");
  const sp = await searchParams;
  const collect = can(actor, "payments.collect");
  const q = one(sp.q).trim().slice(0, 60) || undefined;
  const m = one(sp.method);
  const method = (METHODS as readonly string[]).includes(m) ? m : undefined;
  const refParam = one(sp.ref).trim().toUpperCase();
  const today = businessDateOf(new Date());
  const [totals, payments, toCollect, picked] = await Promise.all([
    paymentTotals(actor), listAllPayments(actor, { method, q }), collect ? bookingsToCollect(actor, q) : Promise.resolve([]),
    collect && /^BK-[0-9]{6}-[A-Z0-9]{5}$/.test(refParam) ? bookingBalance(actor, refParam) : Promise.resolve(null),
  ]);
  const fmt = (minor: string | bigint) => formatMoney(money(BigInt(minor), "AED"), locale);
  const sum = (k: "todayMinor" | "monthMinor") => totals.reduce((a, r) => a + BigInt(r[k]), 0n);
  const major = (minor: string) => (Number(minor) / 100).toFixed(2);
  const tone = { paid: "success", partial: "warning", unpaid: "danger", free: "neutral" } as const;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="payments">
      <PageHeader title={t("payTitle")} subtitle={t("paySubtitle")} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-4">
        <StatTile label={t("collectedToday")}>{fmt(sum("todayMinor"))}</StatTile>
        <StatTile label={t("collectedMonth")}>{fmt(sum("monthMinor"))}</StatTile>
        <StatTile label={t("cashToday")}>{fmt(totals.find((x) => x.method === "cash")?.todayMinor ?? "0")}</StatTile>
        <StatTile label={t("cardToday")}>{fmt(totals.find((x) => x.method === "card_terminal")?.todayMinor ?? "0")}</StatTile>
      </div>

      {collect ? (
        <Panel>
          <FinanceForm op="pay.booking" back={picked ? `app/finance/payments?ref=${picked.reference}` : "app/finance/payments"} locale={locale} className="grid gap-3 p-3" label={t("collect")}>
            <h2 className="font-medium">{t("collect")}</h2>
            {picked ? (
              <p className="rounded-control bg-muted/40 p-2 text-sm">
                <span className="font-mono" dir="ltr">{picked.reference}</span> · {picked.name ?? "—"} · {picked.resource} · {fmtWhen(picked.start, locale)}
                <span className="block">{t("priceLine", { price: fmt(picked.priceMinor), paid: fmt(picked.paidMinor), balance: fmt(picked.balanceMinor) })}</span>
              </p>
            ) : <p className="text-xs text-muted-foreground">{t("collectHint")}</p>}
            <div className={formGrid}>
              <TextField id="pb-ref" name="reference" label={t("booking")} required dir="ltr" maxLength={15} defaultValue={picked?.reference ?? ""} placeholder="BK-261201-ABCDE" />
              <TextField id="pb-amt" name="amount" label={t("amountAed")} required inputMode="decimal" defaultValue={picked && picked.balanceMinor !== "0" ? major(picked.balanceMinor) : ""} />
              <Field label={tb("method")} htmlFor="pb-m">
                <Select id="pb-m" name="method" defaultValue="cash">{METHODS.map((x) => <option key={x} value={x}>{tb(`methods.${x}`)}</option>)}</Select>
              </Field>
              <TextField id="pb-on" name="receivedOn" type="date" label={tb("received")} required defaultValue={today} />
              <TextField id="pb-pref" name="paymentRef" label={tb("reference")} hint={t("payRefHint")} maxLength={120} />
              <TextField id="pb-notes" name="notes" label={tb("notes")} maxLength={1000} />
            </div>
            <div><button type="submit" className={submitBtn}>{t("recordPayment")}</button></div>
          </FinanceForm>
        </Panel>
      ) : null}

      {collect ? (
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
            <h2 className="font-medium">{t("toCollect", { n: toCollect.length })}</h2>
            <form className="flex gap-2" action={`/${locale}/app/finance/payments`}>
              <input name="q" defaultValue={q ?? ""} placeholder={t("searchPh")} aria-label={t("search")} className="h-9 rounded-control border border-input bg-background px-2 text-sm" />
              <button type="submit" className={smallBtn}>{t("search")}</button>
            </form>
          </div>
          {toCollect.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("nothingToCollect")}</p> : (
            <Table>
              <caption className="sr-only">{t("toCollect", { n: toCollect.length })}</caption>
              <THead><TR><TH>{t("booking")}</TH><TH>{t("when")}</TH><TH>{t("customer")}</TH><TH className="text-end">{t("price")}</TH><TH className="text-end">{t("paid")}</TH><TH className="text-end">{t("balance")}</TH><TH><span className="sr-only">{t("actions")}</span></TH></TR></THead>
              <TBody>{toCollect.map((b) => (
                <TR key={b.bookingId}>
                  <TD><span className="font-mono text-xs" dir="ltr">{b.reference}</span> <Badge tone={tone[b.paymentStatus as keyof typeof tone] ?? "neutral"}>{t(`payStatus.${b.paymentStatus}`)}</Badge></TD>
                  <TD className="whitespace-nowrap text-xs">{fmtWhen(b.start, locale)} · {b.resource}</TD>
                  <TD>{b.name ?? "—"}{b.phone ? <span className="block text-xs text-muted-foreground" dir="ltr">{b.phone}</span> : null}</TD>
                  <TD className="text-end tabular-nums">{fmt(b.priceMinor)}</TD>
                  <TD className="text-end tabular-nums">{fmt(b.paidMinor)}</TD>
                  <TD className="text-end font-semibold tabular-nums">{fmt(b.balanceMinor)}</TD>
                  <TD><Link className={smallBtn} href={`/${locale}/app/finance/payments?ref=${b.reference}`}>{t("collectThis")}</Link></TD>
                </TR>))}
              </TBody>
            </Table>
          )}
        </Panel>
      ) : null}

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
          <h2 className="font-medium">{t("allPayments")}</h2>
          <nav className="flex flex-wrap gap-1 text-sm" aria-label={tb("method")}>
            <Link href={`/${locale}/app/finance/payments`} aria-current={!method ? "page" : undefined} className={`rounded-full border px-3 py-1 ${!method ? "border-primary bg-primary/10" : "text-muted-foreground"}`}>{t("all")}</Link>
            {METHODS.map((x) => <Link key={x} href={`/${locale}/app/finance/payments?method=${x}`} aria-current={method === x ? "page" : undefined}
              className={`rounded-full border px-3 py-1 ${method === x ? "border-primary bg-primary/10" : "text-muted-foreground"}`}>{tb(`methods.${x}`)}</Link>)}
          </nav>
        </div>
        {payments.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noPayments")}</p> : (
          <Table>
            <caption className="sr-only">{t("allPayments")}</caption>
            <THead><TR><TH>{tb("receipt")}</TH><TH>{tb("received")}</TH><TH>{t("payer")}</TH><TH>{tb("method")}</TH><TH className="text-end">{tb("amount")}</TH><TH>{t("status")}</TH></TR></THead>
            <TBody>{payments.map((p) => (
              <TR key={p.id} className={p.status === "reversed" ? "opacity-60" : undefined}>
                <TD><Link className="font-mono text-xs underline-offset-2 hover:underline" dir="ltr" href={`/${locale}/app/finance/payments/${p.id}`}>{p.receiptNumber}</Link></TD>
                <TD className="whitespace-nowrap text-xs">{p.receivedOn}{p.staffName ? <span className="block text-muted-foreground">{p.staffName}</span> : null}</TD>
                <TD>{p.payerName ?? (p.payerKind === "sale" ? t("walkIn") : "—")}<span className="block text-xs text-muted-foreground">{p.payerKind === "booking" ? <span dir="ltr">{p.bookingReference}</span> : p.payerKind === "sale" ? <span dir="ltr">{p.saleNumber}</span> : t("academy")}</span></TD>
                <TD className="text-xs">{tb(`methods.${p.method}`)}{p.reference ? <span className="block text-muted-foreground" dir="ltr">{p.reference}</span> : null}</TD>
                <TD className="text-end font-semibold tabular-nums">{fmt(p.amountMinor)}</TD>
                <TD>{p.status === "reversed" ? <Badge tone="neutral">{t("reversed")}</Badge> : <Badge tone="success" dot>{t("recorded")}</Badge>}</TD>
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>
      <p className="text-xs text-muted-foreground">{t("payFootnote")}</p>
    </div>
  );
}
