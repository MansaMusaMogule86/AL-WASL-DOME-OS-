import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { METHODS, Money, StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, one, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { EngagementForm, fmtWhen } from "@/components/engagement/engagement-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { creditsOverview, customerCredit, customerOptions } from "@/modules/engagement/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("engagement"))("creditsTitle") };
}

/** Customer credits (D-056): a store-credit ledger in fils. Immutable entries; corrections are reversals; never negative. */
export default async function CreditsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "customers.read");
  const t = await getTranslations("engagement");
  const tb = await getTranslations("billing");
  const sp = await searchParams;
  const customerId = UUID_RE.test(one(sp.customer)) ? one(sp.customer) : undefined;
  const [o, customers, acct] = await Promise.all([
    creditsOverview(actor), customerOptions(actor), customerId ? customerCredit(actor, customerId) : Promise.resolve(null),
  ]);
  const canUse = can(actor, "credits.use");
  const canIssue = can(actor, "credits.issue");
  const here = customerId ? `app/credits?customer=${customerId}` : "app/credits";

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="credits">
      <PageHeader title={t("creditsTitle")} subtitle={t("creditsSubtitle")} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label={t("creditHeld")}><Money minor={o.totals.balance} locale={locale} /></StatTile>
        <StatTile label={t("creditToppedUp")}><Money minor={o.totals.topups} locale={locale} /></StatTile>
        <StatTile label={t("creditIssued")}><Money minor={o.totals.issued} locale={locale} /></StatTile>
        <StatTile label={t("creditUsed")}><Money minor={o.totals.used} locale={locale} /></StatTile>
      </div>

      <Panel className="grid gap-4 p-3">
        <form method="get" action={`/${locale}/app/credits`} className="flex flex-wrap items-end gap-3" aria-label={t("findCustomer")}>
          <Field label={t("customer")} htmlFor="cr-customer">
            <Select id="cr-customer" name="customer" defaultValue={customerId ?? ""} required>
              <option value="" disabled>{t("chooseCustomer")}</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ""}</option>)}
            </Select>
          </Field>
          <button type="submit" className={smallBtn}>{t("open")}</button>
        </form>

        {acct ? (
          <div className="grid gap-4 border-t pt-3">
            <div className="flex flex-wrap items-center gap-4">
              <span className="text-lg font-semibold">{acct.name}</span>
              <span className="text-2xl font-semibold"><Money minor={acct.balanceMinor} locale={locale} /></span>
              <span className="text-xs text-muted-foreground">{t("availableCredit")}</span>
              <Link href={`/${locale}/app/customers/${acct.customerId}`} className={smallBtn}>{t("profile")}</Link>
            </div>
            <div className="flex flex-wrap items-end gap-4">
              {canUse ? (
                <EngagementForm op="credit.topup" back={here} locale={locale} className="flex flex-wrap items-end gap-2 rounded-panel border p-3" label={t("topUp")}>
                  <input type="hidden" name="customerId" value={acct.customerId} />
                  <TextField id="tu-amt" name="amount" label={tb("amountAed")} required dir="ltr" placeholder="0.00" />
                  <Field label={tb("method")} htmlFor="tu-method"><Select id="tu-method" name="method" defaultValue="cash">{METHODS.map((m) => <option key={m} value={m}>{tb(`methods.${m}`)}</option>)}</Select></Field>
                  <TextField id="tu-ref" name="reference" label={tb("reference")} maxLength={120} />
                  <button type="submit" className={submitBtn}>{t("topUp")}</button>
                </EngagementForm>
              ) : null}
              {canUse && BigInt(acct.balanceMinor) > 0n ? (
                <EngagementForm op="credit.use" back={here} locale={locale} className="flex flex-wrap items-end gap-2 rounded-panel border p-3" label={t("useCredit")}>
                  <input type="hidden" name="customerId" value={acct.customerId} />
                  <TextField id="us-amt" name="amount" label={tb("amountAed")} required dir="ltr" placeholder="0.00" />
                  <TextField id="us-ref" name="reference" label={t("usedFor")} required maxLength={120} hint={t("usedForHint")} />
                  <button type="submit" className={smallBtn}>{t("useCredit")}</button>
                </EngagementForm>
              ) : null}
              {canIssue ? (
                <MoreActions label={t("issueCredit")}>
                  <EngagementForm op="credit.issue" back={here} locale={locale} className="flex flex-wrap items-end gap-2" label={t("issueCredit")}>
                    <input type="hidden" name="customerId" value={acct.customerId} />
                    <Field label={t("type")} htmlFor="is-kind"><Select id="is-kind" name="kind" defaultValue="goodwill">
                      <option value="goodwill">{t("creditKinds.goodwill")}</option><option value="refund_credit">{t("creditKinds.refund_credit")}</option></Select></Field>
                    <TextField id="is-amt" name="amount" label={tb("amountAed")} required dir="ltr" placeholder="0.00" />
                    <TextField id="is-reason" name="reason" label={t("reason")} required maxLength={500} />
                    <button type="submit" className={smallBtn}>{t("issueCredit")}</button>
                  </EngagementForm>
                </MoreActions>
              ) : null}
            </div>
            {acct.entries.length ? (
              <Table>
                <caption className="sr-only">{t("history")}</caption>
                <THead><TR><TH>{t("when")}</TH><TH>{t("type")}</TH><TH>{t("details")}</TH><TH className="text-end">{tb("amount")}</TH>{canIssue ? <TH><span className="sr-only">{t("actions")}</span></TH> : null}</TR></THead>
                <TBody>{acct.entries.map((e) => (
                  <TR key={e.id} className={e.reversed ? "opacity-60" : undefined}>
                    <TD className="whitespace-nowrap">{fmtWhen(e.createdAt, locale)}</TD>
                    <TD><Badge tone={e.kind === "use" ? "neutral" : e.kind === "reversal" ? "danger" : "success"}>{t(`creditKinds.${e.kind}`)}</Badge>{e.reversed ? <span className="block text-xs text-muted-foreground">{t("reversedTag")}</span> : null}</TD>
                    <TD className="text-sm">{[e.method ? tb(`methods.${e.method}`) : null, e.reference, e.reason].filter(Boolean).join(" · ") || "—"}</TD>
                    <TD className={BigInt(e.amountMinor) > 0n ? "text-end font-medium text-success" : "text-end font-medium"}><Money minor={e.amountMinor} currency={e.currency} locale={locale} /></TD>
                    {canIssue ? <TD>{e.kind !== "reversal" && !e.reversed ? (
                      <MoreActions label={t("reverse")}>
                        <EngagementForm op="credit.reverse" back={here} locale={locale} className="flex flex-wrap items-end gap-2" label={t("reverse")}>
                          <input type="hidden" name="customerId" value={acct.customerId} /><input type="hidden" name="entryId" value={e.id} />
                          <TextField id={`rv-${e.id}`} name="reason" label={t("reason")} required maxLength={500} />
                          <button type="submit" className={smallBtn}>{t("reverse")}</button>
                        </EngagementForm>
                      </MoreActions>) : null}</TD> : null}
                  </TR>))}
                </TBody>
              </Table>
            ) : <p className="text-sm text-muted-foreground">{t("noCreditYet")}</p>}
          </div>
        ) : null}
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("creditHolders")}</h2>
        {o.holders.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noHolders")}</p> : (
          <Table>
            <caption className="sr-only">{t("creditHolders")}</caption>
            <THead><TR><TH>{t("customer")}</TH><TH className="text-end">{t("balance")}</TH><TH className="text-end">{t("added")}</TH><TH className="text-end">{t("used")}</TH><TH>{t("lastActivity")}</TH></TR></THead>
            <TBody>{o.holders.map((h) => (
              <TR key={h.customerId}>
                <TD><Link className="underline-offset-2 hover:underline" href={`/${locale}/app/credits?customer=${h.customerId}`}>{h.name}</Link></TD>
                <TD className="text-end font-semibold"><Money minor={h.balanceMinor} locale={locale} /></TD>
                <TD className="text-end"><Money minor={h.addedMinor} locale={locale} /></TD>
                <TD className="text-end"><Money minor={h.usedMinor} locale={locale} /></TD>
                <TD className="whitespace-nowrap">{h.lastActivity ? fmtWhen(h.lastActivity, locale) : "—"}</TD>
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>
      <p className="text-xs text-muted-foreground">{t("creditsFootnote")}</p>
    </div>
  );
}
