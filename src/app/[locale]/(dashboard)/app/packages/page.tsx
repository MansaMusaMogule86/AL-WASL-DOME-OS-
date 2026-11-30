import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { Amount, BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { CustomersForm } from "@/components/customers/form";
import { formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { listPackageProducts } from "@/modules/customers/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("customers"))("packagesTitle") };
}

/** Package products (prepaid session bundles). Selling and redeeming happen on the customer's profile. */
export default async function PackagesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "customers.read");
  const t = await getTranslations("customers");
  const sp = await searchParams;
  const products = await listPackageProducts(actor);
  const manage = can(actor, "memberships.manage");
  const kinds = ["pitch_hours", "game_entries", "party", "other"] as const;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="packages-list">
      <PageHeader title={t("packagesTitle")} subtitle={t("packagesSubtitle")} />
      <BookingNotice sp={sp} />
      <Panel>
        {products.length === 0 ? <p className="p-3 text-sm text-muted-foreground">{t("noProducts")}</p> : (
          <Table>
            <caption className="sr-only">{t("packagesTitle")}</caption>
            <THead><TR><TH>{t("package")}</TH><TH>{t("kindLabel")}</TH><TH>{t("sessionsCol")}</TH><TH>{t("validFor")}</TH><TH>{t("price")}</TH><TH>{t("activeHolders")}</TH>{manage ? <TH>{t("actions")}</TH> : null}</TR></THead>
            <TBody>
              {products.map((p) => (
                <TR key={p.id} className={p.active ? undefined : "opacity-60"}>
                  <TD className="font-medium">{locale === "ar" && p.nameAr ? p.nameAr : p.nameEn}</TD>
                  <TD>{t(`packageKind.${p.kind}`)}</TD>
                  <TD className="tabular-nums">{p.sessions}</TD>
                  <TD>{t("days", { n: p.validDays })}</TD>
                  <TD>{p.priceMinor ? <Amount minor={p.priceMinor} currency={p.currency} locale={locale} /> : t("priceTbc")}</TD>
                  <TD className="tabular-nums">{p.activeCount}</TD>
                  {manage ? <TD>
                    <CustomersForm op="product.active" back="app/packages" locale={locale}>
                      <input type="hidden" name="productId" value={p.id} /><input type="hidden" name="active" value={p.active ? "0" : "1"} />
                      <button type="submit" className={smallBtn}>{p.active ? t("retire") : t("reactivate")}</button>
                    </CustomersForm>
                  </TD> : null}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        {manage ? (
          <CustomersForm op="product.create" back="app/packages" locale={locale} className="grid gap-3 border-t p-3" label={t("newPackage")}>
            <h2 className="font-medium">{t("newPackage")}</h2>
            <div className={formGrid}>
              <TextField id="pp-en" name="nameEn" label={t("fields.nameEn")} required maxLength={80} />
              <TextField id="pp-ar" name="nameAr" label={t("fields.nameAr")} maxLength={80} dir="rtl" />
              <Field label={t("kindLabel")} htmlFor="pp-kind"><Select id="pp-kind" name="kind">{kinds.map((k) => <option key={k} value={k}>{t(`packageKind.${k}`)}</option>)}</Select></Field>
              <TextField id="pp-sessions" name="sessions" type="number" min={1} max={200} label={t("sessionsCol")} required defaultValue={10} />
              <TextField id="pp-days" name="validDays" type="number" min={1} max={730} label={t("validDaysLabel")} required defaultValue={90} />
              <TextField id="pp-price" name="price" label={t("price")} hint={t("priceHint")} placeholder="0.00" dir="ltr" />
            </div>
            <div><button type="submit" className={submitBtn}>{t("createPackage")}</button></div>
          </CustomersForm>
        ) : null}
        <p className="border-t p-3 text-xs text-muted-foreground">{t("packagesHint")}</p>
      </Panel>
    </div>
  );
}
