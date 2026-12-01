import { getTranslations } from "next-intl/server";
import { FinanceForm } from "@/components/finance/finance-ui";
import { formGrid, smallBtn, TextField } from "@/components/sports/sports-ui";
import { Field, Select } from "@/components/ui/primitives";
import { formatMoney, money } from "@/lib/money";
import type { CatalogueItem } from "@/modules/services/server/queries";

/** "Add a request" form: a fixed target (hidden) or a choice of targets / a booking reference; catalogue item or free text. */
export async function RequestForm({ locale, back, catalogue, target, targets }: {
  locale: "en" | "ar"; back: string; catalogue: CatalogueItem[]; target?: string;
  targets?: { value: string; label: string }[];
}) {
  const t = await getTranslations("services");
  const fmt = (minor: string) => formatMoney(money(BigInt(minor), "AED"), locale);
  const name = (c: CatalogueItem) => (locale === "ar" && c.nameAr ? c.nameAr : c.nameEn);
  const label = (c: CatalogueItem) => `${name(c)} — ${c.priceOnRequest ? t("onRequest") : fmt(c.priceMinor)}${c.leadTimeHours ? ` · ${t("noticeH", { h: c.leadTimeHours })}` : ""}`;
  return (
    <FinanceForm op="svc.request" back={back} locale={locale} className="grid gap-3 p-3" label={t("add")}>
      <h2 className="font-medium">{t("add")}</h2>
      {target ? <input type="hidden" name="target" value={target} /> : null}
      <div className={formGrid}>
        {!target && targets ? (
          <Field label={t("for")} htmlFor="sr-t">
            <Select id="sr-t" name="target" defaultValue={targets[0]?.value ?? ""}>
              {targets.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
              {targets.length === 0 ? <option value="">{t("noTargets")}</option> : null}
            </Select>
          </Field>) : null}
        {!target ? <TextField id="sr-ref" name="reference" label={t("orBooking")} hint={t("orBookingHint")} dir="ltr" maxLength={15} placeholder="BK-261201-ABCDE" /> : null}
        <Field label={t("item")} htmlFor="sr-p">
          <Select id="sr-p" name="productId" defaultValue={catalogue[0]?.id ?? ""}>
            {catalogue.map((c) => <option key={c.id} value={c.id}>{label(c)}</option>)}
            <option value="">{t("otherItem")}</option>
          </Select>
        </Field>
        <TextField id="sr-n" name="itemName" label={t("otherName")} hint={t("otherHint")} maxLength={120} />
        <TextField id="sr-q" name="quantity" type="number" min={1} max={1000} label={t("qty")} required defaultValue={1} />
        <TextField id="sr-notes" name="notes" label={t("notes")} maxLength={1000} placeholder={t("notesPh")} />
      </div>
      <div><button type="submit" className={smallBtn}>{t("addButton")}</button></div>
    </FinanceForm>
  );
}
