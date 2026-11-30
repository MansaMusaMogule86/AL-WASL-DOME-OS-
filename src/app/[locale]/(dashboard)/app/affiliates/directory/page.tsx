import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { AFFILIATE_TONE, AffiliateForm, fmtDate } from "@/components/affiliates/affiliate-ui";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { EnumSelect, formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, Input, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { AFFILIATE_CATEGORIES, AFFILIATE_STATUSES, PAYOUT_METHODS } from "@/modules/affiliates/constants";
import { affiliateCounts, listAffiliates } from "@/modules/affiliates/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("affiliates"))("directoryTitle") };
}

/** Affiliate directory (D-058): everyone who refers business to the venue, with status and contact. */
export default async function AffiliateDirectoryPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "affiliates.read");
  const t = await getTranslations("affiliates");
  const sp = await searchParams;
  const status = (AFFILIATE_STATUSES as readonly string[]).includes(one(sp.status)) ? one(sp.status) : undefined;
  const category = (AFFILIATE_CATEGORIES as readonly string[]).includes(one(sp.category)) ? one(sp.category) : undefined;
  const q = one(sp.q).trim().slice(0, 80) || undefined;
  const [rows, counts] = await Promise.all([listAffiliates(actor, { status, category, q }), affiliateCounts(actor)]);
  const manage = can(actor, "affiliates.manage");

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="affiliate-directory">
      <PageHeader title={t("directoryTitle")} subtitle={t("directorySubtitle")} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label={t("statTotal")}>{counts.total}</StatTile>
        <StatTile label={t("statActive")} tone="success">{counts.active}</StatTile>
        <StatTile label={t("statSuspended")}>{counts.suspended}</StatTile>
      </div>

      <Panel>
        <form method="get" action={`/${locale}/app/affiliates/directory`} className="flex flex-wrap items-end gap-3 border-b p-3" aria-label={t("filter")}>
          <Field label={t("search")} htmlFor="af-q"><Input id="af-q" name="q" defaultValue={q ?? ""} maxLength={80} /></Field>
          <Field label={t("status")} htmlFor="af-status">
            <Select id="af-status" name="status" defaultValue={status ?? ""}>
              <option value="">{t("allStatuses")}</option>
              {AFFILIATE_STATUSES.map((s) => <option key={s} value={s}>{t(`statuses.${s}`)}</option>)}
            </Select>
          </Field>
          <Field label={t("category")} htmlFor="af-cat">
            <Select id="af-cat" name="category" defaultValue={category ?? ""}>
              <option value="">{t("allCategories")}</option>
              {AFFILIATE_CATEGORIES.map((c) => <option key={c} value={c}>{t(`categories.${c}`)}</option>)}
            </Select>
          </Field>
          <button type="submit" className={smallBtn}>{t("apply")}</button>
        </form>
        {rows.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{q || status || category ? t("noMatches") : t("noAffiliates")}</p> : (
          <Table>
            <caption className="sr-only">{t("directoryTitle")}</caption>
            <THead><TR><TH>{t("name")}</TH><TH>{t("category")}</TH><TH>{t("contact")}</TH><TH>{t("joined")}</TH><TH>{t("status")}</TH></TR></THead>
            <TBody>{rows.map((a) => (
              <TR key={a.id}>
                <TD className="font-medium"><Link className="underline-offset-2 hover:underline" href={`/${locale}/app/affiliates/directory/${a.id}`}>{a.displayName}</Link></TD>
                <TD>{t(`categories.${a.category}`)}</TD>
                <TD><span className="block">{a.contactName ?? "—"}</span>{a.phone ? <span className="block text-xs text-muted-foreground" dir="ltr">{a.phone}</span> : null}</TD>
                <TD className="whitespace-nowrap">{fmtDate(a.joinedOn, locale)}</TD>
                <TD><Badge tone={AFFILIATE_TONE[a.status] ?? "neutral"} dot>{t(`statuses.${a.status}`)}</Badge></TD>
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>

      {manage ? (
        <Panel>
          <AffiliateForm op="affiliate.create" back="app/affiliates/directory" locale={locale} className="grid gap-3 p-3" label={t("newAffiliate")}>
            <h2 className="font-medium">{t("newAffiliate")}</h2>
            <div className={formGrid}>
              <TextField id="na-name" name="displayName" label={t("name")} required maxLength={120} />
              <EnumSelect id="na-cat" name="category" label={t("category")} values={AFFILIATE_CATEGORIES} ns="affiliates.categories" defaultValue="coach" />
              <TextField id="na-contact" name="contactName" label={t("contactName")} maxLength={120} />
              <TextField id="na-phone" name="phone" label={t("phone")} placeholder="+9715…" dir="ltr" maxLength={20} />
              <TextField id="na-email" name="email" type="email" label={t("email")} dir="ltr" maxLength={254} />
              <EnumSelect id="na-payout" name="payoutMethod" label={t("payoutMethod")} values={PAYOUT_METHODS} ns="affiliates.payoutMethods" defaultValue="bank_transfer" />
              <TextField id="na-notes" name="notes" label={t("notes")} maxLength={2000} className="sm:col-span-2" />
            </div>
            <p className="text-xs text-muted-foreground">{t("noBankDetails")}</p>
            <div><button type="submit" className={submitBtn}>{t("addAffiliate")}</button></div>
          </AffiliateForm>
        </Panel>
      ) : null}
    </div>
  );
}
