import { randomBytes } from "node:crypto";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { fmtDate, pct } from "@/components/affiliates/affiliate-ui";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { MarketingForm } from "@/components/marketing/marketing-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { listCouponRedemptions, listCoupons, type CouponRow } from "@/modules/marketing/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("marketing"))("couponsTitle") };
}

/** Coupons (D-059): the venue's own discount codes, redeemed once per booking at the desk. */
export default async function CouponsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "marketing.read");
  const t = await getTranslations("marketing");
  const sp = await searchParams;
  const [coupons, redemptions] = await Promise.all([listCoupons(actor), listCouponRedemptions(actor)]);
  const manage = can(actor, "marketing.manage");
  const redeem = can(actor, "vouchers.redeem");
  const m = (minor: string | bigint) => formatMoney(money(BigInt(minor), "AED"), locale);
  const today = businessDateOf(new Date());
  const state = (c: CouponRow) => !c.active ? "off" : c.validTo && c.validTo < today ? "expired" : c.validFrom && c.validFrom > today ? "scheduled"
    : c.maxUses != null && c.uses >= c.maxUses ? "usedUp" : "live";
  const live = coupons.filter((c) => state(c) === "live");
  const month = today.slice(0, 7);
  const monthR = redemptions.filter((r) => !r.voided && r.redeemedAt.slice(0, 7) === month);
  const describe = (c: CouponRow) => [
    c.kind === "percent" ? t("cPct", { pct: pct(c.percentBps!) }) : t("cFixed", { amount: m(c.amountMinor!) }),
    c.capMinor ? t("cCap", { amount: m(c.capMinor) }) : null,
    c.minBookingMinor ? t("cMin", { amount: m(c.minBookingMinor) }) : null,
    c.maxUsesPerCustomer ? t("cPerCustomer", { n: c.maxUsesPerCustomer }) : null,
  ].filter(Boolean).join(" · ");
  const suggestion = `AWD${randomBytes(3).toString("hex").toUpperCase()}`;
  const tone = { live: "success", scheduled: "info", expired: "neutral", usedUp: "warning", off: "neutral" } as const;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="coupons">
      <PageHeader title={t("couponsTitle")} subtitle={t("couponsSubtitle")} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label={t("cLive")}>{live.length}</StatTile>
        <StatTile label={t("cUsesMonth")}>{monthR.length}</StatTile>
        <StatTile label={t("cGivenMonth")}>{m(monthR.reduce((a, r) => a + BigInt(r.discountMinor), 0n))}</StatTile>
      </div>

      {redeem ? (
        <Panel>
          <MarketingForm op="coupon.redeem" back="app/marketing/coupons" locale={locale} className="grid gap-3 p-3" label={t("cRedeem")}>
            <h2 className="font-medium">{t("cRedeem")}</h2>
            <p className="text-xs text-muted-foreground">{t("cRedeemHint")}</p>
            <div className={formGrid}>
              <TextField id="cr-code" name="code" label={t("cCode")} required dir="ltr" maxLength={24} placeholder="WELCOME20" />
              <TextField id="cr-ref" name="reference" label={t("cBooking")} required dir="ltr" maxLength={15} placeholder="BK-261201-ABCDE" />
            </div>
            <div><button type="submit" className={submitBtn}>{t("cRedeemButton")}</button></div>
          </MarketingForm>
        </Panel>
      ) : null}

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("cList")}</h2>
        {coupons.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("cNone")}</p> : (
          <Table>
            <caption className="sr-only">{t("cList")}</caption>
            <THead><TR><TH>{t("cCode")}</TH><TH>{t("cTerms")}</TH><TH>{t("cValid")}</TH><TH className="text-end">{t("cUses")}</TH><TH className="text-end">{t("cGiven")}</TH><TH className="text-end">{t("cBookingsValue")}</TH><TH>{t("status")}</TH>{manage ? <TH><span className="sr-only">{t("actions")}</span></TH> : null}</TR></THead>
            <TBody>{coupons.map((c) => {
              const s = state(c);
              return (
                <TR key={c.id} className={s === "live" ? undefined : "opacity-70"}>
                  <TD><span className="font-mono font-semibold" dir="ltr">{c.code}</span><span className="block text-xs text-muted-foreground">{c.name}</span></TD>
                  <TD className="text-xs">{describe(c)}{c.notes ? <span className="block text-muted-foreground">{c.notes}</span> : null}</TD>
                  <TD className="whitespace-nowrap text-xs">{c.validFrom ? fmtDate(c.validFrom, locale) : "—"} → {c.validTo ? fmtDate(c.validTo, locale) : t("noEnd")}</TD>
                  <TD className="text-end tabular-nums">{c.uses}{c.maxUses ? ` / ${c.maxUses}` : ""}</TD>
                  <TD className="text-end tabular-nums">{m(c.discountMinor)}</TD>
                  <TD className="text-end tabular-nums">{m(c.bookingsMinor)}</TD>
                  <TD><Badge tone={tone[s]} dot>{t(`cStates.${s}`)}</Badge></TD>
                  {manage ? (
                    <TD><MarketingForm op="coupon.active" back="app/marketing/coupons" locale={locale}>
                      <input type="hidden" name="couponId" value={c.id} /><input type="hidden" name="active" value={c.active ? "0" : "1"} />
                      <button type="submit" className={smallBtn}>{c.active ? t("switchOff") : t("switchOn")}</button></MarketingForm></TD>
                  ) : null}
                </TR>
              );
            })}</TBody>
          </Table>
        )}
        {manage ? (
          <MarketingForm op="coupon.create" back="app/marketing/coupons" locale={locale} className="grid gap-3 border-t p-3" label={t("cNew")}>
            <h3 className="text-sm font-medium">{t("cNew")}</h3>
            <div className={formGrid}>
              <TextField id="nc-code" name="code" label={t("cCode")} required dir="ltr" maxLength={24} defaultValue={suggestion} hint={t("cCodeHint")} />
              <TextField id="nc-name" name="name" label={t("cName")} required maxLength={120} placeholder={t("cNamePh")} />
              <Field label={t("cKind")} htmlFor="nc-kind">
                <Select id="nc-kind" name="kind" defaultValue="percent"><option value="percent">{t("cKindPercent")}</option><option value="fixed">{t("cKindFixed")}</option></Select>
              </Field>
              <TextField id="nc-pct" name="percent" label={t("cPercent")} hint={t("cPercentHint")} inputMode="decimal" />
              <TextField id="nc-amt" name="amount" label={t("cAmount")} hint={t("cAmountHint")} inputMode="decimal" />
              <TextField id="nc-cap" name="cap" label={t("cCapLabel")} hint={t("optional")} inputMode="decimal" />
              <TextField id="nc-min" name="minBooking" label={t("cMinLabel")} hint={t("optional")} inputMode="decimal" />
              <TextField id="nc-max" name="maxUses" type="number" min={1} label={t("cMaxUses")} hint={t("optional")} />
              <TextField id="nc-per" name="maxPerCustomer" type="number" min={1} label={t("cMaxPer")} hint={t("optional")} defaultValue={1} />
              <TextField id="nc-from" name="validFrom" type="date" label={t("validFrom")} defaultValue={today} />
              <TextField id="nc-to" name="validTo" type="date" label={t("validTo")} hint={t("optional")} />
              <TextField id="nc-notes" name="notes" label={t("notes")} maxLength={1000} />
            </div>
            <div><button type="submit" className={smallBtn}>{t("cCreate")}</button></div>
          </MarketingForm>
        ) : null}
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("cRecent")}</h2>
        {redemptions.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("cNoRedemptions")}</p> : (
          <Table>
            <caption className="sr-only">{t("cRecent")}</caption>
            <THead><TR><TH>{t("when")}</TH><TH>{t("cCode")}</TH><TH>{t("cBooking")}</TH><TH>{t("customer")}</TH><TH className="text-end">{t("cBookingValue")}</TH><TH className="text-end">{t("cDiscount")}</TH>{manage ? <TH><span className="sr-only">{t("actions")}</span></TH> : null}</TR></THead>
            <TBody>{redemptions.map((r) => (
              <TR key={r.id} className={r.voided ? "opacity-60" : undefined}>
                <TD className="whitespace-nowrap text-xs">{fmtWhen(r.redeemedAt, locale)}{r.staffName ? <span className="block text-muted-foreground">{r.staffName}</span> : null}</TD>
                <TD className="font-mono text-xs" dir="ltr">{r.code}{r.voided ? <Badge tone="neutral">{t("voided")}</Badge> : null}</TD>
                <TD className="font-mono text-xs" dir="ltr">{r.reference}</TD>
                <TD>{r.customer ?? "—"}{r.phone ? <span className="block text-xs text-muted-foreground" dir="ltr">{r.phone}</span> : null}</TD>
                <TD className="text-end tabular-nums">{m(r.bookingMinor)}</TD>
                <TD className="text-end font-semibold tabular-nums">{m(r.discountMinor)}</TD>
                {manage ? <TD>{r.voided ? <span className="text-xs text-muted-foreground">{r.voidReason}</span> : (
                  <MoreActions label={t("void")}>
                    <MarketingForm op="coupon.void" back="app/marketing/coupons" locale={locale} className="flex flex-wrap items-end gap-2" label={t("void")}>
                      <input type="hidden" name="redemptionId" value={r.id} />
                      <TextField id={`cv-${r.id.slice(0, 8)}`} name="reason" label={t("reason")} required maxLength={500} />
                      <button type="submit" className={smallBtn}>{t("voidConfirm")}</button>
                    </MarketingForm>
                  </MoreActions>
                )}</TD> : null}
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>
      <p className="text-xs text-muted-foreground">{t("couponsFootnote")}</p>
    </div>
  );
}
