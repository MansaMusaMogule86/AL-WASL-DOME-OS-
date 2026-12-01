import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { AffiliateForm, fmtDate, pct } from "@/components/affiliates/affiliate-ui";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { listOffers, listPartners, listRedemptions, type OfferRow } from "@/modules/affiliates/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("affiliates"))("vouchersTitle") };
}

const OFFER_TYPES = ["percent_discount", "fixed_discount", "two_for_one", "free_item", "special_price"] as const;

/** Vouchers & partner offers (D-058): what the desk honours, redeeming a voucher once, and the redemption log. */
export default async function VouchersPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "affiliates.read");
  const t = await getTranslations("affiliates");
  const sp = await searchParams;
  const [offers, redemptions, partners] = await Promise.all([listOffers(actor), listRedemptions(actor), listPartners(actor)]);
  const redeem = can(actor, "vouchers.redeem");
  const manage = can(actor, "partners.manage");
  const m = (minor: string | bigint) => formatMoney(money(BigInt(minor), "AED"), locale);
  const today = businessDateOf(new Date());
  const usable = (o: OfferRow) => o.active && o.partnerStatus === "active" && (!o.validFrom || o.validFrom <= today) && (!o.validTo || o.validTo >= today)
    && (o.maxRedemptions == null || o.used < o.maxRedemptions);
  const live = offers.filter(usable);
  const monthKey = today.slice(0, 7);
  const thisMonth = redemptions.filter((r) => !r.voided && r.redeemedAt.slice(0, 7) === monthKey);
  const title = (o: { titleEn: string; titleAr: string | null }) => (locale === "ar" && o.titleAr ? o.titleAr : o.titleEn);
  const describe = (o: OfferRow) =>
    o.offerType === "percent_discount" && o.percentBps ? t("offerPct", { pct: pct(o.percentBps) })
    : o.offerType === "fixed_discount" && o.valueMinor ? t("offerFixed", { amount: m(o.valueMinor) })
    : o.offerType === "special_price" && o.valueMinor ? t("offerSpecial", { amount: m(o.valueMinor) })
    : t(`offerTypes.${o.offerType}`);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="vouchers">
      <PageHeader title={t("vouchersTitle")} subtitle={t("vouchersSubtitle")}
        actions={<Link href={`/${locale}/app/affiliates/partners`} className={smallBtn}>{t("partnersTitle")}</Link>} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label={t("vLive")}>{live.length}</StatTile>
        <StatTile label={t("vMonth", { n: thisMonth.length })}>{m(thisMonth.reduce((a, r) => a + BigInt(r.discountMinor), 0n))}</StatTile>
        <StatTile label={t("vOwedMonth")} tone="success">{m(thisMonth.reduce((a, r) => a + BigInt(r.receivableMinor), 0n))}</StatTile>
      </div>

      {redeem ? (
        <Panel>
          {live.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noLiveOffers")}</p> : (
            <AffiliateForm op="voucher.redeem" back="app/affiliates/vouchers" locale={locale} className="grid gap-3 p-3" label={t("redeemTitle")}>
              <h2 className="font-medium">{t("redeemTitle")}</h2>
              <p className="text-xs text-muted-foreground">{t("redeemHint")}</p>
              <div className={formGrid}>
                <Field label={t("offer")} htmlFor="rv-offer">
                  <Select id="rv-offer" name="offerId">{live.map((o) => <option key={o.id} value={o.id}>{o.partnerName} — {title(o)}</option>)}</Select>
                </Field>
                <TextField id="rv-code" name="code" label={t("voucherCode")} hint={t("voucherCodeHint")} dir="ltr" maxLength={40} />
                <TextField id="rv-ref" name="reference" label={t("bookingReference")} hint={t("optional")} placeholder="BK-261201-ABCDE" dir="ltr" maxLength={15} />
                <TextField id="rv-disc" name="discount" label={t("discountGiven")} hint={t("discountHint")} inputMode="decimal" />
                <TextField id="rv-name" name="customerName" label={t("customerName")} maxLength={120} />
                <TextField id="rv-phone" name="customerPhone" label={t("phone")} dir="ltr" maxLength={20} />
                <TextField id="rv-note" name="note" label={t("note")} maxLength={300} className="sm:col-span-2" />
              </div>
              <div><button type="submit" className={submitBtn}>{t("redeemButton")}</button></div>
            </AffiliateForm>
          )}
        </Panel>
      ) : null}

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("offersTitle")}</h2>
        {offers.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noOffers")}</p> : (
          <Table>
            <caption className="sr-only">{t("offersTitle")}</caption>
            <THead><TR><TH>{t("offer")}</TH><TH>{t("partnerName")}</TH><TH>{t("valid")}</TH><TH className="text-end">{t("used")}</TH><TH className="text-end">{t("partnerPays")}</TH><TH>{t("status")}</TH>{manage ? <TH><span className="sr-only">{t("actions")}</span></TH> : null}</TR></THead>
            <TBody>{offers.map((o) => {
              const ok = usable(o);
              return (
                <TR key={o.id} className={ok ? undefined : "opacity-60"}>
                  <TD className="font-medium">{title(o)}<span className="block text-xs font-normal text-muted-foreground">{describe(o)}{o.requiresCode ? ` · ${t("codeNeeded")}` : ""}</span>
                    {o.terms ? <span className="block max-w-80 text-xs font-normal text-muted-foreground">{o.terms}</span> : null}</TD>
                  <TD>{o.partnerName}</TD>
                  <TD className="whitespace-nowrap text-xs">{o.validFrom ? fmtDate(o.validFrom, locale) : "—"} → {o.validTo ? fmtDate(o.validTo, locale) : t("openEnded")}</TD>
                  <TD className="text-end tabular-nums">{o.used}{o.maxRedemptions ? ` / ${o.maxRedemptions}` : ""}</TD>
                  <TD className="text-end tabular-nums">{o.partnerPaysMinor ? m(o.partnerPaysMinor) : "—"}</TD>
                  <TD><Badge tone={ok ? "success" : "neutral"} dot>{ok ? t("offerLive") : !o.active ? t("offerOff") : o.partnerStatus !== "active" ? t("partnerNotActive") : o.maxRedemptions != null && o.used >= o.maxRedemptions ? t("offerUsedUp") : t("offerOutOfDates")}</Badge></TD>
                  {manage ? (
                    <TD><AffiliateForm op="offer.active" back="app/affiliates/vouchers" locale={locale}>
                      <input type="hidden" name="offerId" value={o.id} /><input type="hidden" name="active" value={o.active ? "0" : "1"} />
                      <button type="submit" className={smallBtn}>{o.active ? t("deactivate") : t("activate")}</button></AffiliateForm></TD>
                  ) : null}
                </TR>
              );
            })}</TBody>
          </Table>
        )}
        {manage ? (
          partners.length === 0 ? <p className="border-t p-3 text-sm text-muted-foreground">{t("addPartnerFirst")}</p> : (
            <AffiliateForm op="offer.create" back="app/affiliates/vouchers" locale={locale} className="grid gap-3 border-t p-3" label={t("newOffer")}>
              <h3 className="text-sm font-medium">{t("newOffer")}</h3>
              <div className={formGrid}>
                <Field label={t("partnerName")} htmlFor="no-partner">
                  <Select id="no-partner" name="partnerId">{partners.filter((p) => p.status !== "ended").map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
                </Field>
                <TextField id="no-title" name="titleEn" label={t("offerTitleEn")} required maxLength={120} />
                <TextField id="no-title-ar" name="titleAr" label={t("offerTitleAr")} maxLength={120} dir="rtl" />
                <Field label={t("offerType")} htmlFor="no-type">
                  <Select id="no-type" name="offerType" defaultValue="percent_discount">{OFFER_TYPES.map((x) => <option key={x} value={x}>{t(`offerTypes.${x}`)}</option>)}</Select>
                </Field>
                <TextField id="no-pct" name="percent" label={t("ratePercent")} hint={t("onlyPercent")} inputMode="decimal" />
                <TextField id="no-val" name="value" label={t("offerValue")} hint={t("onlyFixed")} inputMode="decimal" />
                <TextField id="no-pays" name="partnerPays" label={t("partnerPaysLabel")} hint={t("partnerPaysHint")} inputMode="decimal" />
                <TextField id="no-max" name="maxRedemptions" type="number" min={1} label={t("maxRedemptions")} hint={t("optional")} />
                <TextField id="no-from" name="validFrom" type="date" label={t("validFrom")} />
                <TextField id="no-to" name="validTo" type="date" label={t("validTo")} />
                <TextField id="no-terms" name="terms" label={t("offerTerms")} maxLength={2000} className="sm:col-span-2" />
                <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="requiresCode" defaultChecked className="size-4" /> {t("requiresCode")}</label>
              </div>
              <div><button type="submit" className={smallBtn}>{t("addOffer")}</button></div>
            </AffiliateForm>
          )
        ) : null}
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("redemptionsTitle")}</h2>
        {redemptions.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noRedemptions")}</p> : (
          <Table>
            <caption className="sr-only">{t("redemptionsTitle")}</caption>
            <THead><TR><TH>{t("when")}</TH><TH>{t("offer")}</TH><TH>{t("voucherCode")}</TH><TH>{t("booking")}</TH><TH>{t("customerName")}</TH><TH className="text-end">{t("discountGiven")}</TH><TH className="text-end">{t("partnerPays")}</TH>{manage ? <TH><span className="sr-only">{t("actions")}</span></TH> : null}</TR></THead>
            <TBody>{redemptions.map((r) => (
              <TR key={r.id} className={r.voided ? "opacity-60" : undefined}>
                <TD className="whitespace-nowrap text-xs">{fmtWhen(r.redeemedAt, locale)}{r.staffName ? <span className="block text-muted-foreground">{r.staffName}</span> : null}</TD>
                <TD>{locale === "ar" && r.offerAr ? r.offerAr : r.offerEn}<span className="block text-xs text-muted-foreground">{r.partnerName}</span>
                  {r.voided ? <Badge tone="neutral">{t("voided")}{r.voidReason ? `: ${r.voidReason}` : ""}</Badge> : null}</TD>
                <TD className="font-mono text-xs" dir="ltr">{r.code ?? "—"}</TD>
                <TD className="font-mono text-xs" dir="ltr">{r.reference ?? "—"}</TD>
                <TD>{r.customerName ?? "—"}{r.customerPhone ? <span className="block text-xs text-muted-foreground" dir="ltr">{r.customerPhone}</span> : null}</TD>
                <TD className="text-end tabular-nums">{m(r.discountMinor)}</TD>
                <TD className="text-end tabular-nums">{r.receivableMinor !== "0" ? m(r.receivableMinor) : "—"}</TD>
                {manage ? (
                  <TD>{r.voided ? null : (
                    <MoreActions label={t("void")}>
                      <AffiliateForm op="voucher.void" back="app/affiliates/vouchers" locale={locale} className="flex flex-wrap items-end gap-2" label={t("void")}>
                        <input type="hidden" name="redemptionId" value={r.id} />
                        <TextField id={`vd-${r.id.slice(0, 8)}`} name="reason" label={t("reason")} required maxLength={500} />
                        <button type="submit" className={smallBtn}>{t("voidConfirm")}</button>
                      </AffiliateForm>
                    </MoreActions>
                  )}</TD>
                ) : null}
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>
      <p className="text-xs text-muted-foreground">{t("vouchersFootnote")}</p>
    </div>
  );
}
