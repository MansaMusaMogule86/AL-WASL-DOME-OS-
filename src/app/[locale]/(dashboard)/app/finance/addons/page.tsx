import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { FinanceForm } from "@/components/finance/finance-ui";
import { SalesTable } from "@/components/finance/sales-table";
import { MoreActions } from "@/components/shared/more-actions";
import { formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { listProducts, listSales } from "@/modules/finance/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("finance"))("addTitle") };
}

/** Add-ons (D-060): rentals and extras sold with a booking (balls, bibs, referee…), recorded as a POS sale linked to it. */
export default async function AddonsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "invoices.read");
  const t = await getTranslations("finance");
  const tb = await getTranslations("billing");
  const sp = await searchParams;
  const manage = can(actor, "inventory.manage");
  const sell = can(actor, "pos.sell");
  const [addons, sales] = await Promise.all([listProducts(actor, "addon"), listSales(actor, { bookingOnly: true })]);
  const fmt = (minor: string) => formatMoney(money(BigInt(minor), "AED"), locale);
  const name = (p: (typeof addons)[number]) => (locale === "ar" && p.nameAr ? p.nameAr : p.nameEn);
  const major = (minor: string) => (Number(minor) / 100).toFixed(2);
  const active = addons.filter((a) => a.active);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="addons">
      <PageHeader title={t("addTitle")} subtitle={t("addSubtitle")} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label={t("addActive")}>{active.length}</StatTile>
        <StatTile label={t("addUnits30")}>{addons.reduce((a, p) => a + p.units30, 0)}</StatTile>
        <StatTile label={t("addRevenue30")}>{fmt(String(addons.reduce((a, p) => a + BigInt(p.revenue30Minor), 0n)))}</StatTile>
      </div>

      {sell && active.length ? (
        <Panel>
          <FinanceForm op="sale.create" back="app/finance/addons" locale={locale} className="grid gap-3 p-3" label={t("addToBooking")}>
            <h2 className="font-medium">{t("addToBooking")}</h2>
            <div className={formGrid}>
              <TextField id="ab-ref" name="booking" label={t("booking")} required dir="ltr" maxLength={15} placeholder="BK-261201-ABCDE" />
              <Field label={t("addon")} htmlFor="ab-p">
                <Select id="ab-p" name="product" defaultValue={active[0]!.id}>{active.map((a) => <option key={a.id} value={a.id}>{name(a)} — {fmt(a.priceMinor)}</option>)}</Select>
              </Field>
              <TextField id="ab-q" name="quantity" type="number" min={1} max={100} label={t("qty")} required defaultValue={1} />
              <Field label={tb("method")} htmlFor="ab-m">
                <Select id="ab-m" name="method" defaultValue="cash">{["cash", "card_terminal", "bank_transfer", "other"].map((x) => <option key={x} value={x}>{tb(`methods.${x}`)}</option>)}</Select>
              </Field>
            </div>
            <div><button type="submit" className={submitBtn}>{t("addCharge")}</button></div>
            <p className="text-xs text-muted-foreground">{t("addHint")}</p>
          </FinanceForm>
        </Panel>
      ) : null}

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("addCatalogue")}</h2>
        {addons.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("addNone")}</p> : (
          <Table>
            <caption className="sr-only">{t("addCatalogue")}</caption>
            <THead><TR><TH>{t("addon")}</TH><TH className="text-end">{t("priceInclVat")}</TH><TH className="text-end">{t("units30")}</TH><TH className="text-end">{t("revenue30")}</TH><TH>{t("status")}</TH>{manage ? <TH><span className="sr-only">{t("actions")}</span></TH> : null}</TR></THead>
            <TBody>{addons.map((a) => (
              <TR key={a.id} className={a.active ? undefined : "opacity-60"}>
                <TD>{name(a)}{a.category ? <span className="block text-xs text-muted-foreground">{a.category}</span> : null}</TD>
                <TD className="text-end tabular-nums">{fmt(a.priceMinor)}</TD>
                <TD className="text-end tabular-nums">{a.units30}</TD>
                <TD className="text-end tabular-nums">{fmt(a.revenue30Minor)}</TD>
                <TD>{a.active ? <Badge tone="success" dot>{t("onSale")}</Badge> : <Badge tone="neutral">{t("off")}</Badge>}</TD>
                {manage ? <TD>
                  <MoreActions label={t("edit")}>
                    <FinanceForm op="product.update" back="app/finance/addons" locale={locale} className="flex flex-wrap items-end gap-2" label={t("edit")}>
                      <input type="hidden" name="productId" value={a.id} />
                      <TextField id={`ap-${a.id.slice(0, 8)}`} name="price" label={t("priceInclVat")} inputMode="decimal" defaultValue={major(a.priceMinor)} />
                      <Field label={t("status")} htmlFor={`aa-${a.id.slice(0, 8)}`}>
                        <Select id={`aa-${a.id.slice(0, 8)}`} name="active" defaultValue={a.active ? "1" : "0"}><option value="1">{t("onSale")}</option><option value="0">{t("off")}</option></Select>
                      </Field>
                      <button type="submit" className={smallBtn}>{t("save")}</button>
                    </FinanceForm>
                  </MoreActions></TD> : null}
              </TR>))}
            </TBody>
          </Table>
        )}
        {manage ? (
          <FinanceForm op="product.create" back="app/finance/addons" locale={locale} className="grid gap-3 border-t p-3" label={t("addNew")}>
            <input type="hidden" name="kind" value="addon" />
            <h3 className="text-sm font-medium">{t("addNew")}</h3>
            <div className={formGrid}>
              <TextField id="an-en" name="nameEn" label={t("nameEn")} required maxLength={120} placeholder={t("addNamePh")} />
              <TextField id="an-ar" name="nameAr" label={t("nameAr")} maxLength={120} dir="rtl" />
              <TextField id="an-cat" name="category" label={t("category")} maxLength={60} placeholder={t("addCatPh")} />
              <TextField id="an-p" name="price" label={t("priceInclVat")} required inputMode="decimal" />
            </div>
            <div><button type="submit" className={smallBtn}>{t("create")}</button></div>
          </FinanceForm>
        ) : null}
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("addRecent")}</h2>
        <SalesTable sales={sales} locale={locale} back="app/finance/addons" canVoid={can(actor, "invoices.issue")} today={businessDateOf(new Date())} />
      </Panel>
    </div>
  );
}
