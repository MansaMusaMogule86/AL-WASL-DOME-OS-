import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { FinanceForm } from "@/components/finance/finance-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { formGrid, smallBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatMoney, money } from "@/lib/money";
import { listProducts, stockMovements } from "@/modules/finance/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("finance"))("stockTitle") };
}

/** Inventory (D-060): goods for sale, stock on hand from immutable movements, receiving, counts and waste. */
export default async function InventoryPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "inventory.manage");
  const t = await getTranslations("finance");
  const sp = await searchParams;
  const [goods, moves] = await Promise.all([listProducts(actor, "good"), stockMovements(actor)]);
  const fmt = (minor: string | bigint) => formatMoney(money(BigInt(minor), "AED"), locale);
  const name = (p: { nameEn: string; nameAr: string | null }) => (locale === "ar" && p.nameAr ? p.nameAr : p.nameEn);
  const major = (minor: string) => (Number(minor) / 100).toFixed(2);
  const low = goods.filter((g) => g.active && g.trackStock && g.reorderLevel != null && g.onHand <= g.reorderLevel);
  const stockValue = goods.reduce((a, g) => a + (g.lastCostMinor && g.onHand > 0 ? BigInt(g.lastCostMinor) * BigInt(g.onHand) : 0n), 0n);
  const reasonTone = { purchase: "success", sale: "info", adjustment: "warning", return: "success", waste: "danger", void: "neutral" } as const;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="inventory">
      <PageHeader title={t("stockTitle")} subtitle={t("stockSubtitle")} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-4">
        <StatTile label={t("stockProducts")}>{goods.filter((g) => g.active).length}</StatTile>
        <StatTile label={t("stockUnits")}>{goods.reduce((a, g) => a + (g.trackStock ? Math.max(g.onHand, 0) : 0), 0)}</StatTile>
        <StatTile label={t("stockValue")}>{fmt(stockValue)}</StatTile>
        <StatTile label={t("lowStock")} tone={low.length ? "danger" : undefined}>{low.length}</StatTile>
      </div>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("stockGoods")}</h2>
        {goods.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noProducts")}</p> : (
          <Table>
            <caption className="sr-only">{t("stockGoods")}</caption>
            <THead><TR><TH>{t("product")}</TH><TH className="text-end">{t("priceInclVat")}</TH><TH className="text-end">{t("onHand")}</TH><TH className="text-end">{t("units30")}</TH><TH className="text-end">{t("lastCost")}</TH><TH><span className="sr-only">{t("actions")}</span></TH></TR></THead>
            <TBody>{goods.map((g) => (
              <TR key={g.id} className={g.active ? undefined : "opacity-60"}>
                <TD>{name(g)}{g.sku ? <span className="ms-1 font-mono text-xs text-muted-foreground" dir="ltr">{g.sku}</span> : null}
                  {g.category ? <span className="block text-xs text-muted-foreground">{g.category}</span> : null}
                  {!g.active ? <Badge tone="neutral">{t("off")}</Badge> : null}</TD>
                <TD className="text-end tabular-nums">{fmt(g.priceMinor)}</TD>
                <TD className="text-end tabular-nums">{g.trackStock ? <>{g.onHand}{g.reorderLevel != null && g.onHand <= g.reorderLevel ? <> <Badge tone="danger">{t("reorder")}</Badge></> : null}</> : <span className="text-xs text-muted-foreground">{t("notTracked")}</span>}</TD>
                <TD className="text-end tabular-nums">{g.units30}</TD>
                <TD className="text-end tabular-nums text-muted-foreground">{g.lastCostMinor ? fmt(g.lastCostMinor) : "—"}</TD>
                <TD><div className="flex flex-wrap gap-2">
                  {g.trackStock ? (
                    <MoreActions label={t("stockMove")}>
                      <FinanceForm op="stock.record" back="app/finance/inventory" locale={locale} className="flex flex-wrap items-end gap-2" label={t("stockMove")}>
                        <input type="hidden" name="productId" value={g.id} />
                        <Field label={t("moveType")} htmlFor={`mt-${g.id.slice(0, 8)}`}>
                          <Select id={`mt-${g.id.slice(0, 8)}`} name="reason" defaultValue="purchase">{["purchase", "adjustment", "return", "waste"].map((x) => <option key={x} value={x}>{t(`move.${x}`)}</option>)}</Select>
                        </Field>
                        <TextField id={`mq-${g.id.slice(0, 8)}`} name="quantity" type="number" min={-100000} max={100000} label={t("qty")} required hint={t("qtyHint")} />
                        <TextField id={`mc-${g.id.slice(0, 8)}`} name="unitCost" label={t("unitCost")} inputMode="decimal" hint={t("unitCostHint")} />
                        <TextField id={`mn-${g.id.slice(0, 8)}`} name="note" label={t("note")} maxLength={300} hint={t("noteHint")} />
                        <button type="submit" className={smallBtn}>{t("save")}</button>
                      </FinanceForm>
                    </MoreActions>) : null}
                  {can(actor, "inventory.manage") ? (
                    <MoreActions label={t("edit")}>
                      <FinanceForm op="product.update" back="app/finance/inventory" locale={locale} className="flex flex-wrap items-end gap-2" label={t("edit")}>
                        <input type="hidden" name="productId" value={g.id} />
                        <TextField id={`gp-${g.id.slice(0, 8)}`} name="price" label={t("priceInclVat")} inputMode="decimal" defaultValue={major(g.priceMinor)} />
                        <Field label={t("status")} htmlFor={`ga-${g.id.slice(0, 8)}`}>
                          <Select id={`ga-${g.id.slice(0, 8)}`} name="active" defaultValue={g.active ? "1" : "0"}><option value="1">{t("onSale")}</option><option value="0">{t("off")}</option></Select>
                        </Field>
                        <button type="submit" className={smallBtn}>{t("save")}</button>
                      </FinanceForm>
                    </MoreActions>) : null}
                </div></TD>
              </TR>))}
            </TBody>
          </Table>
        )}
        <FinanceForm op="product.create" back="app/finance/inventory" locale={locale} className="grid gap-3 border-t p-3" label={t("stockNew")}>
          <input type="hidden" name="kind" value="good" />
          <h3 className="text-sm font-medium">{t("stockNew")}</h3>
          <div className={formGrid}>
            <TextField id="gn-en" name="nameEn" label={t("nameEn")} required maxLength={120} placeholder={t("goodNamePh")} />
            <TextField id="gn-ar" name="nameAr" label={t("nameAr")} maxLength={120} dir="rtl" />
            <TextField id="gn-sku" name="sku" label="SKU" maxLength={24} dir="ltr" hint={t("optional")} />
            <TextField id="gn-cat" name="category" label={t("category")} maxLength={60} placeholder={t("goodCatPh")} />
            <TextField id="gn-p" name="price" label={t("priceInclVat")} required inputMode="decimal" />
            <TextField id="gn-r" name="reorderLevel" type="number" min={0} label={t("reorderLevel")} hint={t("optional")} />
            <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" name="trackStock" defaultChecked /> {t("trackStock")}</label>
          </div>
          <div><button type="submit" className={smallBtn}>{t("create")}</button></div>
        </FinanceForm>
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("stockHistory")}</h2>
        {moves.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noMoves")}</p> : (
          <Table>
            <caption className="sr-only">{t("stockHistory")}</caption>
            <THead><TR><TH>{t("when")}</TH><TH>{t("product")}</TH><TH>{t("moveType")}</TH><TH className="text-end">{t("qty")}</TH><TH>{t("note")}</TH></TR></THead>
            <TBody>{moves.map((m) => (
              <TR key={m.id}>
                <TD className="whitespace-nowrap text-xs">{fmtWhen(m.at, locale)}{m.staffName ? <span className="block text-muted-foreground">{m.staffName}</span> : null}</TD>
                <TD>{name({ nameEn: m.productEn, nameAr: m.productAr })}</TD>
                <TD><Badge tone={reasonTone[m.reason as keyof typeof reasonTone] ?? "neutral"}>{t(`move.${m.reason}`)}</Badge></TD>
                <TD className={`text-end tabular-nums ${m.quantity < 0 ? "text-danger" : ""}`}>{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</TD>
                <TD className="text-xs">{m.saleNumber ? <span className="font-mono" dir="ltr">{m.saleNumber}</span> : null}{m.note ? <span className="block text-muted-foreground">{m.note}</span> : null}
                  {m.unitCostMinor ? <span className="block text-muted-foreground">{t("atCost", { cost: fmt(m.unitCostMinor) })}</span> : null}</TD>
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>
    </div>
  );
}
