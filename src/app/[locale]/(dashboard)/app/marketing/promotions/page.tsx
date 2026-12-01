import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { fmtDate, pct } from "@/components/affiliates/affiliate-ui";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { MarketingForm } from "@/components/marketing/marketing-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { formGrid, smallBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { addDays, businessDateOf } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { listPromotions, promotionTargets, type PromotionRow } from "@/modules/marketing/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("marketing"))("promosTitle") };
}

const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/** Promotions (D-059): time-boxed price changes applied by the booking engine itself (quotes and new bookings). */
export default async function PromotionsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "marketing.read");
  const t = await getTranslations("marketing");
  const sp = await searchParams;
  const manage = can(actor, "pricing.manage") && can(actor, "marketing.manage");
  const [promos, targets] = await Promise.all([listPromotions(actor), manage ? promotionTargets(actor) : Promise.resolve([])]);
  const m = (minor: string | bigint) => formatMoney(money(BigInt(minor), "AED"), locale);
  const today = businessDateOf(new Date());
  const state = (p: PromotionRow) => (p.status === "ended" ? "ended" : p.validTo < today ? "finished" : p.validFrom > today ? "scheduled" : "running");
  const tone = { running: "success", scheduled: "info", finished: "neutral", ended: "neutral" } as const;
  const days = (d: number[]) => (d.length === 7 ? t("pEveryDay") : d.map((x) => t(`pDay.${x}`)).join(" "));
  const running = promos.filter((p) => state(p) === "running");
  const sum = (k: "revenueMinor" | "discountMinor") => m(promos.reduce((a, p) => a + BigInt(p[k]), 0n));
  const name = (x: { nameEn: string; nameAr: string }) => (locale === "ar" ? x.nameAr : x.nameEn);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="promotions">
      <PageHeader title={t("promosTitle")} subtitle={t("promosSubtitle")} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-4">
        <StatTile label={t("pRunning")}>{running.length}</StatTile>
        <StatTile label={t("pBooked")}>{promos.reduce((a, p) => a + p.bookings, 0)}</StatTile>
        <StatTile label={t("pRevenue")}>{sum("revenueMinor")}</StatTile>
        <StatTile label={t("pDiscount")}>{sum("discountMinor")}</StatTile>
      </div>

      {promos.length === 0 ? <Panel><p className="p-4 text-sm text-muted-foreground">{t("pNone")}</p></Panel> : promos.map((p) => {
        const s = state(p);
        return (
          <Panel key={p.id} className={s === "running" || s === "scheduled" ? undefined : "opacity-75"}>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b p-3">
              <div className="min-w-0">
                <h2 className="font-medium">{p.name} <Badge tone={tone[s]} dot>{t(`pStates.${s}`)}</Badge></h2>
                <p className="text-sm">{p.kind === "percent" ? t("pPctOff", { pct: pct(p.percentBps!) }) : t("pFixedPrice", { amount: m(p.priceMinor!) })}
                  {" · "}{days(p.weekdays)} · <span dir="ltr">{p.start}–{p.end === "00:00" ? "24:00" : p.end}</span></p>
                <p className="text-xs text-muted-foreground">{fmtDate(p.validFrom, locale)} → {fmtDate(p.validTo, locale)} · <span dir="ltr">{p.resources.join(", ")}</span></p>
                {p.notes ? <p className="text-xs text-muted-foreground">{p.notes}</p> : null}
                {p.status === "ended" ? <p className="text-xs text-muted-foreground">{t("pEndedBecause", { reason: p.endReason ?? "" })}</p> : null}
              </div>
              <div className="grid grid-cols-3 gap-4 text-end text-sm">
                <div><span className="block text-xs text-muted-foreground">{t("pBookings")}</span><span className="tabular-nums">{p.bookings}</span></div>
                <div><span className="block text-xs text-muted-foreground">{t("pRevenueShort")}</span><span className="tabular-nums">{m(p.revenueMinor)}</span></div>
                <div><span className="block text-xs text-muted-foreground">{t("pDiscountShort")}</span><span className="tabular-nums">{m(p.discountMinor)}</span></div>
              </div>
            </div>
            <Table>
              <caption className="sr-only">{t("pPrices", { name: p.name })}</caption>
              <THead><TR><TH>{t("pPitch")}</TH><TH>{t("pWhen")}</TH><TH className="text-end">{t("pWas")}</TH><TH className="text-end">{t("pNow")}</TH></TR></THead>
              <TBody>{p.rules.map((r, i) => (
                <TR key={i}>
                  <TD className="font-mono text-xs" dir="ltr">{r.resource}</TD>
                  <TD className="text-xs">{days(r.days)} · <span dir="ltr">{r.start}–{r.end === "00:00" ? "24:00" : r.end}</span></TD>
                  <TD className="text-end tabular-nums text-muted-foreground line-through">{m(r.wasMinor)}</TD>
                  <TD className="text-end font-semibold tabular-nums">{m(r.nowMinor)} <span className="text-xs font-normal text-muted-foreground">{t("pPerSlot", { n: r.slotMinutes })}</span></TD>
                </TR>))}
              </TBody>
            </Table>
            {manage && p.status === "active" && s !== "finished" ? (
              <div className="border-t p-3">
                <MoreActions label={t("pEnd")}>
                  <MarketingForm op="promo.end" back="app/marketing/promotions" locale={locale} className="flex flex-wrap items-end gap-2" label={t("pEnd")}>
                    <input type="hidden" name="promotionId" value={p.id} />
                    <TextField id={`pe-${p.id.slice(0, 8)}`} name="reason" label={t("reason")} required maxLength={500} />
                    <button type="submit" className={smallBtn}>{t("pEndConfirm")}</button>
                  </MarketingForm>
                </MoreActions>
              </div>
            ) : null}
          </Panel>
        );
      })}

      {manage ? (
        <Panel>
          <MarketingForm op="promo.create" back="app/marketing/promotions" locale={locale} className="grid gap-3 p-3" label={t("pNew")}>
            <h2 className="font-medium">{t("pNew")}</h2>
            <p className="text-xs text-muted-foreground">{t("pNewHint")}</p>
            <div className={formGrid}>
              <TextField id="np-name" name="name" label={t("cName")} required maxLength={120} placeholder={t("pNamePh")} />
              <Field label={t("cKind")} htmlFor="np-kind">
                <Select id="np-kind" name="kind" defaultValue="percent"><option value="percent">{t("pKindPercent")}</option><option value="price">{t("pKindPrice")}</option></Select>
              </Field>
              <TextField id="np-pct" name="percent" label={t("cPercent")} hint={t("pPercentHint")} inputMode="decimal" />
              <TextField id="np-price" name="price" label={t("pPriceLabel")} hint={t("pPriceHint")} inputMode="decimal" />
              <TextField id="np-start" name="start" type="time" label={t("pFrom")} required defaultValue="06:00" />
              <TextField id="np-end" name="end" type="time" label={t("pTo")} required defaultValue="16:00" hint={t("pToHint")} />
              <TextField id="np-vf" name="validFrom" type="date" label={t("validFrom")} required defaultValue={today} />
              <TextField id="np-vt" name="validTo" type="date" label={t("validTo")} required defaultValue={addDays(today, 30)} />
            </div>
            <fieldset className="grid gap-2">
              <legend className="text-sm font-medium">{t("pDays")}</legend>
              <div className="flex flex-wrap gap-3">{DAYS.map((d) => (
                <label key={d} className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="weekdays" value={d} defaultChecked={d <= 4 || d === 7} />{t(`pDay.${d}`)}</label>
              ))}</div>
            </fieldset>
            <fieldset className="grid gap-2">
              <legend className="text-sm font-medium">{t("pPitches")}</legend>
              {targets.length === 0 ? <p className="text-xs text-muted-foreground">{t("pNoPitches")}</p> : (
                <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">{targets.map((x) => (
                  <label key={x.id} className="flex items-center gap-1.5 text-sm">
                    <input type="checkbox" name="resources" value={x.id} />
                    <span>{name(x)} <span className="text-xs text-muted-foreground" dir="ltr">{x.code} · {x.loMinor === x.hiMinor ? m(x.loMinor) : `${m(x.loMinor)}–${m(x.hiMinor)}`}</span></span>
                  </label>))}
                </div>
              )}
            </fieldset>
            <TextField id="np-notes" name="notes" label={t("notes")} maxLength={1000} />
            <div><button type="submit" className={smallBtn}>{t("pCreate")}</button></div>
          </MarketingForm>
        </Panel>
      ) : null}
      <p className="text-xs text-muted-foreground">{t("promosFootnote")}</p>
    </div>
  );
}
