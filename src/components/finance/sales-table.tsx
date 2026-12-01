import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { FinanceForm } from "@/components/finance/finance-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { smallBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { formatMoney, money } from "@/lib/money";
import type { SaleRow } from "@/modules/finance/server/queries";

/** Recent POS sales with their receipt and (today, with invoices.issue) a void action. */
export async function SalesTable({ sales, locale, back, canVoid, today }: { sales: SaleRow[]; locale: "en" | "ar"; back: string; canVoid: boolean; today: string }) {
  const t = await getTranslations("finance");
  const tb = await getTranslations("billing");
  const fmt = (minor: string) => formatMoney(money(BigInt(minor), "AED"), locale);
  if (sales.length === 0) return <p className="p-4 text-sm text-muted-foreground">{t("noSales")}</p>;
  return (
    <Table>
      <caption className="sr-only">{t("recentSales")}</caption>
      <THead><TR><TH>{t("sale")}</TH><TH>{t("when")}</TH><TH>{t("items")}</TH><TH className="text-end">{tb("amount")}</TH><TH>{t("status")}</TH>{canVoid ? <TH><span className="sr-only">{t("actions")}</span></TH> : null}</TR></THead>
      <TBody>{sales.map((s) => (
        <TR key={s.id} className={s.status === "voided" ? "opacity-60" : undefined}>
          <TD className="font-mono text-xs" dir="ltr">{s.number}{s.paymentId ? <Link className="block text-muted-foreground underline-offset-2 hover:underline" href={`/${locale}/app/finance/payments/${s.paymentId}`}>{s.receiptNumber}</Link> : null}</TD>
          <TD className="whitespace-nowrap text-xs">{fmtWhen(s.at, locale)}{s.staffName ? <span className="block text-muted-foreground">{s.staffName}</span> : null}</TD>
          <TD className="max-w-xs text-xs">{s.items}{s.bookingReference ? <span className="block font-mono text-muted-foreground" dir="ltr">{s.bookingReference}</span> : null}</TD>
          <TD className="text-end font-semibold tabular-nums">{fmt(s.totalMinor)}<span className="block text-xs font-normal text-muted-foreground">{s.method ? tb(`methods.${s.method}`) : ""}</span></TD>
          <TD>{s.status === "voided" ? <Badge tone="neutral">{t("voided")}</Badge> : <Badge tone="success" dot>{t("paid")}</Badge>}
            {s.voidReason ? <span className="block text-xs text-muted-foreground">{s.voidReason}</span> : null}</TD>
          {canVoid ? <TD>{s.status === "completed" && s.at.slice(0, 10) <= today && new Date(s.at).toLocaleDateString("en-CA", { timeZone: "Asia/Dubai" }) === today ? (
            <MoreActions label={t("voidSale")}>
              <FinanceForm op="sale.void" back={back} locale={locale} className="flex flex-wrap items-end gap-2" label={t("voidSale")}>
                <input type="hidden" name="saleId" value={s.id} />
                <TextField id={`sv-${s.id.slice(0, 8)}`} name="reason" label={tb("reason")} required maxLength={500} />
                <button type="submit" className={smallBtn}>{t("voidSale")}</button>
              </FinanceForm>
            </MoreActions>) : null}</TD> : null}
        </TR>))}
      </TBody>
    </Table>
  );
}
