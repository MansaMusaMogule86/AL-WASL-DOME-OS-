import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { academyName, BillingForm, BillingStatus, fmtDay, METHODS, Money, StatTile, today } from "@/components/billing/billing-ui";
import { BookingNotice, one, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { formGrid, smallBtn, submitBtn, Tabs, TextField } from "@/components/sports/sports-ui";
import { Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { billingTargets, billingTotals, listInvoices, listPayments } from "@/modules/billing/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("billing"))("invoicesTitle") };
}

const FILTERS = ["all", "open", "overdue", "draft", "paid"] as const;

/** Academy invoices & payments (D-055). Payments are recorded manually — no payment provider is connected (D-010). */
export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "invoices.read");
  const t = await getTranslations("billing");
  const sp = await searchParams;
  const tab = one(sp.tab) === "payments" ? "payments" : "invoices";
  const filter = (FILTERS as readonly string[]).includes(one(sp.status)) ? one(sp.status) : "all";
  const academyId = UUID_RE.test(one(sp.academy)) ? one(sp.academy) : undefined;
  const [totals, invoices, payments, targets] = await Promise.all([
    billingTotals(actor),
    tab === "invoices" ? listInvoices(actor, { status: filter === "all" ? undefined : filter, academyId }) : Promise.resolve([]),
    tab === "payments" ? listPayments(actor, academyId) : Promise.resolve([]),
    billingTargets(actor),
  ]);
  const canIssue = can(actor, "invoices.issue");
  const canCollect = can(actor, "payments.collect");
  const base = `/${locale}/app/academies/invoices`;
  const backHere = `app/academies/invoices?tab=${tab}`;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="billing-invoices">
      <PageHeader title={t("invoicesTitle")} subtitle={t("invoicesSubtitle")}
        actions={<Link href={`/${locale}/app/academies/balances`} className={smallBtn}>{t("balancesTitle")}</Link>} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label={t("kpi.invoiced")}><Money minor={totals.invoiced} locale={locale} /></StatTile>
        <StatTile label={t("kpi.collected")} tone="success"><Money minor={totals.collected} locale={locale} /></StatTile>
        <StatTile label={t("kpi.outstanding")}><Money minor={totals.outstanding} locale={locale} /></StatTile>
        <StatTile label={t("kpi.overdue", { n: totals.overdueCount })} tone={totals.overdueCount ? "danger" : undefined}>
          <Money minor={totals.overdue} locale={locale} />
        </StatTile>
      </div>

      <Tabs current={tab} items={[
        { key: "invoices", label: t("tabInvoices"), href: `${base}` },
        { key: "payments", label: t("tabPayments"), href: `${base}?tab=payments` },
      ]} />

      {tab === "invoices" ? (
        <Panel>
          <div className="flex flex-wrap items-center gap-2 border-b p-3">
            {FILTERS.map((f) => (
              <Link key={f} href={f === "all" ? base : `${base}?status=${f}`} aria-current={filter === f ? "page" : undefined}
                className={filter === f ? "rounded-control bg-brand px-3 py-1 text-xs font-medium text-brand-foreground" : "rounded-control border px-3 py-1 text-xs hover:bg-muted"}>
                {t(`filter.${f}`)}
              </Link>
            ))}
          </div>
          {invoices.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noInvoices")}</p> : (
            <Table>
              <caption className="sr-only">{t("invoicesTitle")}</caption>
              <THead><TR><TH>{t("number")}</TH><TH>{t("academy")}</TH><TH>{t("issued")}</TH><TH>{t("due")}</TH><TH>{t("total")}</TH><TH>{t("outstanding")}</TH><TH>{t("statusLabel")}</TH></TR></THead>
              <TBody>
                {invoices.map((i) => (
                  <TR key={i.id}>
                    <TD className="font-medium"><Link className="underline-offset-2 hover:underline" href={`${base}/${i.id}`}>{i.number ?? t("draftLabel")}</Link></TD>
                    <TD>{academyName(i.academyEn, i.academyAr, locale)}</TD>
                    <TD className="whitespace-nowrap">{fmtDay(i.issueDate, locale)}</TD>
                    <TD className="whitespace-nowrap">{fmtDay(i.dueDate, locale)}</TD>
                    <TD><Money minor={i.totalMinor} currency={i.currency} locale={locale} /></TD>
                    <TD><Money minor={i.status === "draft" ? "0" : i.outstandingMinor} currency={i.currency} locale={locale} strong /></TD>
                    <TD><BillingStatus status={i.status} /></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
          {canIssue ? (
            <BillingForm op="invoice.create" back="app/academies/invoices" locale={locale} className="grid gap-3 border-t p-3" label={t("newInvoice")}>
              <h2 className="font-medium">{t("newInvoice")}</h2>
              <div className={formGrid}>
                <Field label={t("academy")} htmlFor="ni-academy">
                  <Select id="ni-academy" name="academyId" required defaultValue={academyId ?? ""}>
                    <option value="" disabled>{t("chooseAcademy")}</option>
                    {targets.academies.map((a) => <option key={a.id} value={a.id}>{academyName(a.nameEn, a.nameAr, locale)}</option>)}
                  </Select>
                </Field>
                <Field label={t("contractOptional")} htmlFor="ni-contract" hint={t("contractHint")}>
                  <Select id="ni-contract" name="contractId" defaultValue="">
                    <option value="">{t("noContract")}</option>
                    {targets.contracts.map((k) => <option key={k.id} value={k.id}>{k.reference} · {k.title}</option>)}
                  </Select>
                </Field>
                <TextField id="ni-from" name="periodStart" type="date" label={t("periodStart")} />
                <TextField id="ni-to" name="periodEnd" type="date" label={t("periodEnd")} />
                <TextField id="ni-due" name="dueDate" type="date" label={t("due")} hint={t("dueHint")} />
              </div>
              <div><button type="submit" className={submitBtn}>{t("createDraft")}</button></div>
            </BillingForm>
          ) : null}
        </Panel>
      ) : (
        <Panel>
          {payments.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noPayments")}</p> : (
            <Table>
              <caption className="sr-only">{t("tabPayments")}</caption>
              <THead><TR><TH>{t("receipt")}</TH><TH>{t("academy")}</TH><TH>{t("received")}</TH><TH>{t("method")}</TH><TH>{t("amount")}</TH><TH>{t("unallocated")}</TH><TH>{t("appliedTo")}</TH><TH>{t("statusLabel")}</TH>{canIssue ? <TH>{t("actions")}</TH> : null}</TR></THead>
              <TBody>
                {payments.map((p) => (
                  <TR key={p.id} className={p.status === "reversed" ? "opacity-60" : undefined}>
                    <TD className="font-medium">{p.receiptNumber}{p.reference ? <span className="block text-xs text-muted-foreground">{p.reference}</span> : null}</TD>
                    <TD>{academyName(p.academyEn, p.academyAr, locale)}</TD>
                    <TD className="whitespace-nowrap">{fmtDay(p.receivedOn, locale)}</TD>
                    <TD>{t(`methods.${p.method}`)}</TD>
                    <TD><Money minor={p.amountMinor} currency={p.currency} locale={locale} /></TD>
                    <TD>{p.status === "recorded" ? <Money minor={p.leftMinor} currency={p.currency} locale={locale} /> : "—"}</TD>
                    <TD className="text-xs">{p.invoices ?? "—"}</TD>
                    <TD><BillingStatus status={p.status} />{p.reversedReason ? <span className="block text-xs text-muted-foreground">{p.reversedReason}</span> : null}</TD>
                    {canIssue ? <TD>{p.status === "recorded" ? (
                      <MoreActions label={t("reverse")}>
                        <BillingForm op="payment.reverse" back={backHere} locale={locale} className="flex flex-wrap items-end gap-2" label={t("reverse")}>
                          <input type="hidden" name="paymentId" value={p.id} />
                          <TextField id={`rv-${p.id}`} name="reason" label={t("reason")} required maxLength={500} />
                          <button type="submit" className={smallBtn}>{t("confirmReverse")}</button>
                        </BillingForm>
                      </MoreActions>) : null}</TD> : null}
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
          {canCollect ? (
            <BillingForm op="payment.record" back={backHere} locale={locale} className="grid gap-3 border-t p-3" label={t("recordPayment")}>
              <h2 className="font-medium">{t("recordPayment")}</h2>
              <div className={formGrid}>
                <Field label={t("academy")} htmlFor="rp-academy">
                  <Select id="rp-academy" name="academyId" required defaultValue={academyId ?? ""}>
                    <option value="" disabled>{t("chooseAcademy")}</option>
                    {targets.academies.map((a) => <option key={a.id} value={a.id}>{academyName(a.nameEn, a.nameAr, locale)}</option>)}
                  </Select>
                </Field>
                <TextField id="rp-amount" name="amount" label={t("amountAed")} required placeholder="0.00" dir="ltr" />
                <Field label={t("method")} htmlFor="rp-method">
                  <Select id="rp-method" name="method" defaultValue="bank_transfer">{METHODS.map((m) => <option key={m} value={m}>{t(`methods.${m}`)}</option>)}</Select>
                </Field>
                <TextField id="rp-date" name="receivedOn" type="date" label={t("received")} required defaultValue={today()} />
                <TextField id="rp-ref" name="reference" label={t("reference")} maxLength={120} hint={t("referenceHint")} />
              </div>
              <p className="text-xs text-muted-foreground">{t("unallocatedHint")}</p>
              <div><button type="submit" className={submitBtn}>{t("recordPayment")}</button></div>
            </BillingForm>
          ) : null}
        </Panel>
      )}
      <p className="text-xs text-muted-foreground">{t("manualNote")}</p>
    </div>
  );
}
