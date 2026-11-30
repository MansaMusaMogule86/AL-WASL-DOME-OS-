import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { AffiliateForm, fmtDate, pct } from "@/components/affiliates/affiliate-ui";
import { BookingNotice, one, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, Input, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { formatMoney, money, parseMajor } from "@/lib/money";
import { AFFILIATE_CATEGORIES } from "@/modules/affiliates/constants";
import { affiliateOptions, listCommissionRules, previewCommission, type RuleVersion } from "@/modules/affiliates/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("affiliates"))("rulesTitle") };
}

function TermFields({ idp, t, today }: { idp: string; t: Awaited<ReturnType<typeof getTranslations>>; today: string }) {
  return (
    <div className={formGrid}>
      <Field label={t("kind")} htmlFor={`${idp}-kind`}>
        <Select id={`${idp}-kind`} name="kind" defaultValue="percentage">
          <option value="percentage">{t("kinds.percentage")}</option><option value="fixed">{t("kinds.fixed")}</option>
        </Select>
      </Field>
      <TextField id={`${idp}-rate`} name="rate" label={t("ratePercent")} hint={t("rateHint")} placeholder="5" inputMode="decimal" />
      <TextField id={`${idp}-amount`} name="amount" label={t("fixedAmount")} hint={t("fixedHint")} placeholder="25.00" inputMode="decimal" />
      <Field label={t("appliesTo")} htmlFor={`${idp}-applies`}>
        <Select id={`${idp}-applies`} name="appliesTo" defaultValue="every_booking">
          <option value="every_booking">{t("applies.every_booking")}</option><option value="first_booking">{t("applies.first_booking")}</option>
        </Select>
      </Field>
      <TextField id={`${idp}-cap`} name="cap" label={t("cap")} hint={t("optional")} inputMode="decimal" />
      <TextField id={`${idp}-min`} name="minBase" label={t("minBase")} hint={t("optional")} inputMode="decimal" />
      <TextField id={`${idp}-from`} name="effectiveFrom" type="date" label={t("effectiveFrom")} required defaultValue={today} />
      <TextField id={`${idp}-note`} name="note" label={t("note")} maxLength={500} />
    </div>
  );
}

/** Commission rules (D-058): versioned terms; a change is a new version from a date, history never changes. */
export default async function CommissionRulesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "affiliates.read");
  const t = await getTranslations("affiliates");
  const sp = await searchParams;
  const today = businessDateOf(new Date());
  const [rules, affiliates] = await Promise.all([listCommissionRules(actor, today), affiliateOptions(actor)]);
  const manage = can(actor, "commissions.approve");
  const m = (minor: string | null) => (minor == null ? "—" : formatMoney(money(BigInt(minor), "AED"), locale));
  const terms = (v: RuleVersion | null) => (!v ? "—" : v.kind === "percentage" ? pct(v.rateBps!) : m(v.amountMinor));

  // Calculator
  const pAff = UUID_RE.test(one(sp.affiliate)) ? one(sp.affiliate) : affiliates[0]?.id;
  let gross: bigint | null = null;
  try { gross = parseMajor(one(sp.amount) || "300", "AED").amountMinor; } catch { gross = null; }
  const preview = pAff && gross != null && gross > 0n ? await previewCommission(actor, pAff, gross) : null;
  const scopeLabel = (r: (typeof rules)[number]) =>
    r.scope === "global" ? t("scopes.global") : r.scope === "category" ? `${t("scopes.category")}: ${t(`categories.${r.category}`)}` : `${t("scopes.affiliate")}: ${r.affiliateName}`;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="commission-rules">
      <PageHeader title={t("rulesTitle")} subtitle={t("rulesSubtitle")} />
      <BookingNotice sp={sp} />
      <p className="rounded-control border bg-surface p-3 text-xs text-muted-foreground">{t("rulesPrecedence")}</p>

      <Panel>
        {rules.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noRules")}</p> : (
          <Table>
            <caption className="sr-only">{t("rulesTitle")}</caption>
            <THead><TR><TH>{t("rule")}</TH><TH>{t("scope")}</TH><TH>{t("terms")}</TH><TH>{t("appliesTo")}</TH><TH>{t("inForce")}</TH><TH>{t("status")}</TH>{manage ? <TH><span className="sr-only">{t("actions")}</span></TH> : null}</TR></THead>
            <TBody>{rules.map((r) => (
              <TR key={r.id} className={r.active ? undefined : "opacity-60"}>
                <TD className="font-medium">{r.name}<span className="block text-xs font-normal text-muted-foreground">{t("versionN", { n: r.versions[0]?.version ?? 0 })}</span></TD>
                <TD>{scopeLabel(r)}</TD>
                <TD className="tabular-nums">
                  <span className="font-semibold">{terms(r.current)}</span>
                  {r.current?.capMinor ? <span className="block text-xs text-muted-foreground">{t("capShort", { cap: m(r.current.capMinor) })}</span> : null}
                  {r.next ? <span className="block text-xs text-warning">{t("changesOn", { terms: terms(r.next), date: fmtDate(r.next.effectiveFrom, locale) })}</span> : null}
                </TD>
                <TD>{r.current ? t(`applies.${r.current.appliesTo}`) : "—"}</TD>
                <TD className="whitespace-nowrap">{r.current ? fmtDate(r.current.effectiveFrom, locale) : r.next ? t("startsOn", { date: fmtDate(r.next.effectiveFrom, locale) }) : "—"}</TD>
                <TD><Badge tone={r.active ? "success" : "neutral"} dot>{r.active ? t("ruleActive") : t("ruleInactive")}</Badge></TD>
                {manage ? (
                  <TD>
                    <div className="flex flex-wrap gap-1.5">
                      <MoreActions label={t("newVersion")}>
                        <AffiliateForm op="rule.version" back="app/affiliates/rules" locale={locale} className="grid gap-3" label={t("newVersion")}>
                          <input type="hidden" name="ruleId" value={r.id} />
                          <TermFields idp={`v-${r.id.slice(0, 8)}`} t={t} today={today} />
                          <div><button type="submit" className={smallBtn}>{t("saveVersion")}</button></div>
                        </AffiliateForm>
                      </MoreActions>
                      <AffiliateForm op="rule.active" back="app/affiliates/rules" locale={locale}>
                        <input type="hidden" name="ruleId" value={r.id} /><input type="hidden" name="active" value={r.active ? "0" : "1"} />
                        <button type="submit" className={smallBtn}>{r.active ? t("deactivate") : t("activate")}</button>
                      </AffiliateForm>
                    </div>
                  </TD>
                ) : null}
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-2">
        <Panel className="grid content-start gap-3 p-3">
          <h2 className="font-medium">{t("calculator")}</h2>
          {affiliates.length === 0 ? <p className="text-sm text-muted-foreground">{t("noAffiliates")}</p> : (
            <form method="get" action={`/${locale}/app/affiliates/rules`} className="flex flex-wrap items-end gap-3" aria-label={t("calculator")}>
              <Field label={t("affiliate")} htmlFor="pc-aff">
                <Select id="pc-aff" name="affiliate" defaultValue={pAff}>{affiliates.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
              </Field>
              <Field label={t("bookingAmount")} htmlFor="pc-amt"><Input id="pc-amt" name="amount" inputMode="decimal" defaultValue={one(sp.amount) || "300"} className="w-32" /></Field>
              <button type="submit" className={smallBtn}>{t("calculate")}</button>
            </form>
          )}
          {pAff && gross != null ? (
            preview ? (
              <p className="rounded-control border bg-surface p-3 text-sm">
                {t("previewResult", { gross: m(gross.toString()), base: m(preview.baseMinor), amount: m(preview.amountMinor), rule: preview.ruleName })}
              </p>
            ) : <p className="text-sm text-muted-foreground">{t("noRuleApplies")}</p>
          ) : null}
          <p className="text-xs text-muted-foreground">{t("baseNote")}</p>
        </Panel>

        {manage ? (
          <Panel>
            <AffiliateForm op="rule.create" back="app/affiliates/rules" locale={locale} className="grid gap-3 p-3" label={t("newRule")}>
              <h2 className="font-medium">{t("newRule")}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField id="nr-name" name="name" label={t("ruleName")} required maxLength={80} />
                <Field label={t("scope")} htmlFor="nr-scope">
                  <Select id="nr-scope" name="scope" defaultValue={rules.some((r) => r.scope === "global") ? "affiliate" : "global"}>
                    <option value="global">{t("scopes.global")}</option><option value="category">{t("scopes.category")}</option><option value="affiliate">{t("scopes.affiliate")}</option>
                  </Select>
                </Field>
                <Field label={t("forCategory")} htmlFor="nr-cat" hint={t("onlyCategory")}>
                  <Select id="nr-cat" name="category" defaultValue=""><option value="">—</option>
                    {AFFILIATE_CATEGORIES.map((c) => <option key={c} value={c}>{t(`categories.${c}`)}</option>)}</Select>
                </Field>
                <Field label={t("forAffiliate")} htmlFor="nr-aff" hint={t("onlyAffiliate")}>
                  <Select id="nr-aff" name="affiliateId" defaultValue=""><option value="">—</option>
                    {affiliates.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
                </Field>
              </div>
              <TermFields idp="nr" t={t} today={today} />
              <div><button type="submit" className={submitBtn}>{t("createRule")}</button></div>
            </AffiliateForm>
          </Panel>
        ) : null}
      </div>
    </div>
  );
}
