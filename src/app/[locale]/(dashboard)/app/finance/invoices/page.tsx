import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { BillingStatus, StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { FinanceForm } from "@/components/finance/finance-ui";
import { formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatMoney, money } from "@/lib/money";
import { invoiceTotals, listAllInvoices } from "@/modules/finance/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("finance"))("invTitle") };
}

const STATUSES = ["open", "draft", "overdue", "partially_paid", "paid", "credited"] as const;

/** Invoices (D-060): every invoice — customer tax invoices for bookings and academy invoices — in one list. */
export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "invoices.read");
  const t = await getTranslations("finance");
  const tb = await getTranslations("billing");
  const sp = await searchParams;
  const s = one(sp.status);
  const status = (STATUSES as readonly string[]).includes(s) ? s : undefined;
  const k = one(sp.kind);
  const kind = k === "booking" || k === "academy" ? k : undefined;
  const q = one(sp.q).trim().slice(0, 60) || undefined;
  const [totals, invoices] = await Promise.all([invoiceTotals(actor), listAllInvoices(actor, { status, kind, q })]);
  const fmt = (minor: string) => formatMoney(money(BigInt(minor), "AED"), locale);
  const issue = can(actor, "invoices.issue");
  const href = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ status, kind, q, ...o }).filter(([, v]) => v) as [string, string][]);
    return `/${locale}/app/finance/invoices${p.size ? `?${p}` : ""}`;
  };
  const chip = (on: boolean) => `rounded-full border px-3 py-1 ${on ? "border-primary bg-primary/10" : "text-muted-foreground"}`;
  const link = (i: (typeof invoices)[number]) => (i.kind === "booking" ? `/${locale}/app/finance/invoices/${i.id}` : `/${locale}/app/academies/invoices/${i.id}`);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="finance-invoices">
      <PageHeader title={t("invTitle")} subtitle={t("invSubtitle")} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-4">
        <StatTile label={t("invMonth")}>{fmt(totals.monthMinor)}</StatTile>
        <StatTile label={t("vatMonth")}>{fmt(totals.vatMonthMinor)}</StatTile>
        <StatTile label={t("outstanding")}>{fmt(totals.outstandingMinor)}</StatTile>
        <StatTile label={t("overdue")} tone={totals.overdueMinor !== "0" ? "danger" : undefined}>{fmt(totals.overdueMinor)}</StatTile>
      </div>

      {issue ? (
        <Panel>
          <FinanceForm op="inv.booking" back="app/finance/invoices" locale={locale} className="grid gap-3 p-3" label={t("invBooking")}>
            <h2 className="font-medium">{t("invBooking")}</h2>
            <p className="text-xs text-muted-foreground">{t("invBookingHint")}</p>
            <div className={formGrid}>
              <TextField id="ib-ref" name="reference" label={t("booking")} required dir="ltr" maxLength={15} placeholder="BK-261201-ABCDE" />
              <TextField id="ib-to" name="billTo" label={t("billTo")} hint={t("billToHint")} maxLength={160} />
              <TextField id="ib-trn" name="billToTrn" label={t("billToTrn")} hint={t("billToTrnHint")} dir="ltr" maxLength={15} inputMode="numeric" />
              <TextField id="ib-notes" name="notes" label={tb("notes")} maxLength={2000} />
            </div>
            <div><button type="submit" className={submitBtn}>{t("createDraft")}</button></div>
          </FinanceForm>
        </Panel>
      ) : null}

      <Panel>
        <div className="grid gap-2 border-b p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-medium">{t("allInvoices")}{totals.drafts ? <span className="ms-2 text-xs text-muted-foreground">{t("draftsCount", { n: totals.drafts })}</span> : null}</h2>
            <form className="flex gap-2" action={`/${locale}/app/finance/invoices`}>
              {status ? <input type="hidden" name="status" value={status} /> : null}{kind ? <input type="hidden" name="kind" value={kind} /> : null}
              <input name="q" defaultValue={q ?? ""} placeholder={t("invSearchPh")} aria-label={t("search")} className="h-9 rounded-control border border-input bg-background px-2 text-sm" />
              <button type="submit" className={smallBtn}>{t("search")}</button>
            </form>
          </div>
          <nav className="flex flex-wrap gap-1 text-sm" aria-label={t("status")}>
            <Link href={href({ status: undefined })} className={chip(!status)} aria-current={!status ? "page" : undefined}>{t("all")}</Link>
            {STATUSES.map((x) => <Link key={x} href={href({ status: x })} className={chip(status === x)} aria-current={status === x ? "page" : undefined}>{x === "open" ? t("open") : tb(`status.${x}`)}</Link>)}
            <span className="mx-1 text-muted-foreground">·</span>
            <Link href={href({ kind: undefined })} className={chip(!kind)}>{t("allKinds")}</Link>
            <Link href={href({ kind: "booking" })} className={chip(kind === "booking")}>{t("kindBooking")}</Link>
            <Link href={href({ kind: "academy" })} className={chip(kind === "academy")}>{t("academy")}</Link>
          </nav>
        </div>
        {invoices.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noInvoices")}</p> : (
          <Table>
            <caption className="sr-only">{t("allInvoices")}</caption>
            <THead><TR><TH>{tb("number")}</TH><TH>{t("billTo")}</TH><TH>{tb("issued")}</TH><TH>{tb("due")}</TH><TH className="text-end">{tb("total")}</TH><TH className="text-end">{tb("vat")}</TH><TH className="text-end">{tb("outstanding")}</TH><TH>{t("status")}</TH></TR></THead>
            <TBody>{invoices.map((i) => (
              <TR key={i.id}>
                <TD><Link className="font-mono text-xs underline-offset-2 hover:underline" dir="ltr" href={link(i)}>{i.number ?? tb("draftLabel")}</Link></TD>
                <TD>{i.party ?? "—"}<span className="block text-xs text-muted-foreground">{i.kind === "booking" ? <span dir="ltr">{i.bookingReference}</span> : t("academy")}</span></TD>
                <TD className="whitespace-nowrap text-xs">{i.issueDate ?? "—"}</TD>
                <TD className="whitespace-nowrap text-xs">{i.dueDate}</TD>
                <TD className="text-end tabular-nums">{fmt(i.totalMinor)}</TD>
                <TD className="text-end tabular-nums text-muted-foreground">{fmt(i.vatMinor)}</TD>
                <TD className="text-end font-semibold tabular-nums">{fmt(i.outstandingMinor)}</TD>
                <TD><BillingStatus status={i.status} /></TD>
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>
      <p className="text-xs text-muted-foreground">{t("invFootnote")}</p>
    </div>
  );
}
