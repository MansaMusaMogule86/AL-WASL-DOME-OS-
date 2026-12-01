import { getTranslations } from "next-intl/server";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { FinanceForm } from "@/components/finance/finance-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { smallBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { formatMoney, money } from "@/lib/money";
import type { ServiceRequestRow } from "@/modules/services/server/queries";

const tone = { requested: "warning", confirmed: "info", declined: "neutral", delivered: "success", cancelled: "neutral" } as const;

/** Service requests with their staff actions (confirm with a quote, decline, deliver, cancel, charge). */
export async function RequestList({ rows, locale, back, canDecide, canCharge, showTarget = true }: {
  rows: ServiceRequestRow[]; locale: "en" | "ar"; back: string; canDecide: boolean; canCharge: boolean; showTarget?: boolean;
}) {
  const t = await getTranslations("services");
  const tb = await getTranslations("billing");
  const fmt = (minor: string | bigint) => formatMoney(money(BigInt(minor), "AED"), locale);
  if (rows.length === 0) return <p className="p-4 text-sm text-muted-foreground">{t("none")}</p>;
  return (
    <Table>
      <caption className="sr-only">{t("listCaption")}</caption>
      <THead><TR><TH>{t("when")}</TH>{showTarget ? <TH>{t("for")}</TH> : null}<TH>{t("item")}</TH><TH className="text-end">{t("price")}</TH><TH>{t("statusCol")}</TH>{canDecide || canCharge ? <TH><span className="sr-only">{t("actions")}</span></TH> : null}</TR></THead>
      <TBody>{rows.map((r) => {
        const total = r.unitPriceMinor != null ? BigInt(r.unitPriceMinor) * BigInt(r.quantity) : null;
        const id = r.id.slice(0, 8);
        return (
          <TR key={r.id} className={r.status === "cancelled" || r.status === "declined" ? "opacity-60" : undefined}>
            <TD className="whitespace-nowrap text-xs">{fmtWhen(r.neededAt, locale)}{r.pitch ? <span className="block text-muted-foreground" dir="ltr">{r.pitch}</span> : null}</TD>
            {showTarget ? <TD className="text-sm">{r.targetTitle}<span className="block text-xs text-muted-foreground">{t(`kind.${r.kind}`)}{r.targetRef ? <> · <span dir="ltr">{r.targetRef}</span></> : null}</span></TD> : null}
            <TD className="text-sm"><span className="font-medium">{r.quantity}× {r.itemName}</span>
              {r.notes ? <span className="block text-xs text-muted-foreground">{r.notes}</span> : null}
              <span className="block text-xs text-muted-foreground">{r.source === "organizer" ? t("byOrganizer") : t("byStaff")}{r.requestedBy ? ` · ${r.requestedBy}` : ""}</span></TD>
            <TD className="text-end tabular-nums text-sm">{total != null ? <>{fmt(total)}{r.quantity > 1 ? <span className="block text-xs text-muted-foreground">{t("each", { price: fmt(r.unitPriceMinor!) })}</span> : null}</> : <span className="text-xs text-muted-foreground">{t("toQuote")}</span>}</TD>
            <TD><Badge tone={tone[r.status as keyof typeof tone] ?? "neutral"} dot>{t(`status.${r.status}`)}</Badge>
              {r.saleNumber ? <span className="block font-mono text-xs text-muted-foreground" dir="ltr">{t("charged", { n: r.saleNumber })}</span> : null}
              {r.decisionNote ? <span className="block text-xs text-muted-foreground">{r.decisionNote}</span> : null}</TD>
            {canDecide || canCharge ? (
              <TD><div className="flex flex-wrap items-start gap-2">
                {canDecide && (r.status === "requested" || r.status === "declined") ? (
                  <FinanceForm op="svc.update" back={back} locale={locale} className="flex flex-wrap items-end gap-2" label={t("confirm")}>
                    <input type="hidden" name="requestId" value={r.id} /><input type="hidden" name="status" value="confirmed" />
                    {r.unitPriceMinor == null || r.priceOnRequest ? <TextField id={`sp-${id}`} name="price" label={t("unitPrice")} inputMode="decimal" required={r.unitPriceMinor == null} /> : null}
                    <button type="submit" className={smallBtn}>{t("confirm")}</button>
                  </FinanceForm>) : null}
                {canDecide && r.status === "confirmed" ? (
                  <FinanceForm op="svc.update" back={back} locale={locale}><input type="hidden" name="requestId" value={r.id} /><input type="hidden" name="status" value="delivered" />
                    <button type="submit" className={smallBtn}>{t("deliver")}</button></FinanceForm>) : null}
                {canCharge && (r.status === "confirmed" || r.status === "delivered") && !r.saleId && r.unitPriceMinor != null && r.unitPriceMinor !== "0" ? (
                  <MoreActions label={t("charge")}>
                    <FinanceForm op="svc.charge" back={back} locale={locale} className="flex flex-wrap items-end gap-2" label={t("charge")}>
                      <input type="hidden" name="requestId" value={r.id} />
                      <Field label={tb("method")} htmlFor={`sm-${id}`}>
                        <Select id={`sm-${id}`} name="method" defaultValue="cash">{["cash", "card_terminal", "bank_transfer", "other"].map((x) => <option key={x} value={x}>{tb(`methods.${x}`)}</option>)}</Select>
                      </Field>
                      <button type="submit" className={smallBtn}>{t("chargeNow", { amount: fmt(total!) })}</button>
                    </FinanceForm>
                  </MoreActions>) : null}
                {canDecide && (r.status === "requested" || r.status === "confirmed") && !r.saleId ? (
                  <MoreActions label={t("declineOrCancel")}>
                    <FinanceForm op="svc.update" back={back} locale={locale} className="flex flex-wrap items-end gap-2" label={t("declineOrCancel")}>
                      <input type="hidden" name="requestId" value={r.id} />
                      <Field label={t("what")} htmlFor={`sd-${id}`}>
                        <Select id={`sd-${id}`} name="status" defaultValue="declined"><option value="declined">{t("decline")}</option><option value="cancelled">{t("cancel")}</option></Select>
                      </Field>
                      <TextField id={`sn-${id}`} name="note" label={tb("reason")} maxLength={500} hint={t("reasonHint")} />
                      <button type="submit" className={smallBtn}>{t("save")}</button>
                    </FinanceForm>
                  </MoreActions>) : null}
              </div></TD>) : null}
          </TR>
        );
      })}</TBody>
    </Table>
  );
}
