import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { FinanceForm } from "@/components/finance/finance-ui";
import { SalesTable } from "@/components/finance/sales-table";
import { formGrid, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { listProducts, listSales, salesToday } from "@/modules/finance/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("finance"))("posTitle") };
}

/** Point of sale (D-060): sell drinks, merchandise and add-ons; paid at once; optional link to a booking. */
export default async function PosPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "pos.sell");
  const t = await getTranslations("finance");
  const tb = await getTranslations("billing");
  const sp = await searchParams;
  const [products, sales, today] = await Promise.all([listProducts(actor), listSales(actor, { today: true }), salesToday(actor)]);
  const sellable = products.filter((p) => p.active && (!p.trackStock || p.onHand > 0));
  const fmt = (minor: string) => formatMoney(money(BigInt(minor), "AED"), locale);
  const name = (p: (typeof products)[number]) => (locale === "ar" && p.nameAr ? p.nameAr : p.nameEn);
  const day = businessDateOf(new Date());

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="pos">
      <PageHeader title={t("posTitle")} subtitle={t("posSubtitle")} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label={t("salesToday")}>{today.count}</StatTile>
        <StatTile label={t("salesTodayValue")}>{fmt(today.totalMinor)}</StatTile>
        <StatTile label={t("lowStock")}>{products.filter((p) => p.active && p.trackStock && p.reorderLevel != null && p.onHand <= p.reorderLevel).length}</StatTile>
      </div>
      <Panel>
        <FinanceForm op="sale.create" back="app/finance/pos" locale={locale} className="grid gap-3 p-3" label={t("newSale")}>
          <h2 className="font-medium">{t("newSale")}</h2>
          {sellable.length === 0 ? <p className="text-sm text-muted-foreground">{t("noProducts")}</p> : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{sellable.map((p, i) => (
              <label key={p.id} className="flex items-center justify-between gap-2 rounded-control border p-2 text-sm">
                <span className="min-w-0">
                  <span className="block font-medium">{name(p)}</span>
                  <span className="text-xs text-muted-foreground">{fmt(p.priceMinor)} · {p.kind === "addon" ? t("addon") : t("good")}{p.trackStock ? ` · ${t("inStock", { n: p.onHand })}` : ""}</span>
                </span>
                <input type="hidden" name="product" value={p.id} />
                <input type="number" name="quantity" min={0} max={p.trackStock ? p.onHand : 1000} defaultValue={0} aria-label={t("qtyOf", { name: name(p) })}
                  className="h-9 w-16 rounded-control border border-input bg-background px-2 text-end tabular-nums" data-index={i} />
              </label>))}
            </div>
          )}
          <div className={formGrid}>
            <Field label={tb("method")} htmlFor="ps-m">
              <Select id="ps-m" name="method" defaultValue="cash">{["cash", "card_terminal", "bank_transfer", "other"].map((x) => <option key={x} value={x}>{tb(`methods.${x}`)}</option>)}</Select>
            </Field>
            <TextField id="ps-b" name="booking" label={t("forBooking")} hint={t("forBookingHint")} dir="ltr" maxLength={15} placeholder="BK-261201-ABCDE" />
            <TextField id="ps-r" name="paymentRef" label={tb("reference")} hint={t("payRefHint")} maxLength={120} />
          </div>
          <div><button type="submit" className={submitBtn}>{t("chargeSale")}</button></div>
          <p className="text-xs text-muted-foreground">{t("posHint")}</p>
        </FinanceForm>
      </Panel>
      <Panel>
        <h2 className="flex items-center gap-2 border-b p-3 font-medium">{t("salesTodayList")} <Badge tone="neutral">{sales.length}</Badge></h2>
        <SalesTable sales={sales} locale={locale} back="app/finance/pos" canVoid={can(actor, "invoices.issue")} today={day} />
      </Panel>
    </div>
  );
}
