import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { FinanceForm } from "@/components/finance/finance-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { EXPENSE_CATEGORIES, listExpenses } from "@/modules/finance/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("finance"))("expTitle") };
}

/** Expenses (D-060): what the venue spends — with input VAT, supplier TRN and drawer cash — month by month. */
export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "expenses.record");
  const t = await getTranslations("finance");
  const tb = await getTranslations("billing");
  const sp = await searchParams;
  const today = businessDateOf(new Date());
  const m = one(sp.month);
  const month = /^\d{4}-\d{2}$/.test(m) ? m : today.slice(0, 7);
  const rows = await listExpenses(actor, month);
  const live = rows.filter((e) => e.status === "recorded");
  const fmt = (minor: string | bigint) => formatMoney(money(BigInt(minor), "AED"), locale);
  const sum = (k: "totalMinor" | "vatMinor" | "netMinor", list = live) => list.reduce((a, e) => a + BigInt(e[k]), 0n);
  const byCat = EXPENSE_CATEGORIES.map((c) => ({ c, total: sum("totalMinor", live.filter((e) => e.category === c)) })).filter((x) => x.total > 0n)
    .sort((a, b) => (b.total > a.total ? 1 : -1));
  const max = byCat[0]?.total ?? 1n;
  const shift = (n: number) => { const [y, mo] = month.split("-").map(Number); const d = new Date(Date.UTC(y!, mo! - 1 + n, 1)); return d.toISOString().slice(0, 7); };
  const label = new Intl.DateTimeFormat(locale === "ar" ? "ar-AE" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="expenses">
      <PageHeader title={t("expTitle")} subtitle={t("expSubtitle")} />
      <BookingNotice sp={sp} />
      <nav className="flex items-center gap-3 text-sm" aria-label={t("month")}>
        <Link className={smallBtn} href={`/${locale}/app/finance/expenses?month=${shift(-1)}`}>←</Link>
        <span className="font-medium">{label}</span>
        {month < today.slice(0, 7) ? <Link className={smallBtn} href={`/${locale}/app/finance/expenses?month=${shift(1)}`}>→</Link> : null}
      </nav>
      <div className="grid gap-3 sm:grid-cols-4">
        <StatTile label={t("expTotal")}>{fmt(sum("totalMinor"))}</StatTile>
        <StatTile label={t("expNet")}>{fmt(sum("netMinor"))}</StatTile>
        <StatTile label={t("expVat")}>{fmt(sum("vatMinor"))}</StatTile>
        <StatTile label={t("expCount")}>{live.length}</StatTile>
      </div>

      {byCat.length ? (
        <Panel>
          <h2 className="border-b p-3 font-medium">{t("expByCategory")}</h2>
          <ul className="grid gap-2 p-3">{byCat.map((x) => (
            <li key={x.c} className="grid grid-cols-[10rem_minmax(0,1fr)_auto] items-center gap-3 text-sm">
              <span>{t(`expCat.${x.c}`)}</span>
              <span className="h-2 rounded-full bg-muted"><span className="block h-2 rounded-full bg-primary" style={{ width: `${Number((x.total * 100n) / max)}%` }} /></span>
              <span className="tabular-nums">{fmt(x.total)}</span>
            </li>))}
          </ul>
        </Panel>
      ) : null}

      <Panel>
        <FinanceForm op="expense.record" back="app/finance/expenses" locale={locale} className="grid gap-3 p-3" label={t("expNew")}>
          <h2 className="font-medium">{t("expNew")}</h2>
          <div className={formGrid}>
            <TextField id="ex-d" name="date" type="date" label={t("expDate")} required defaultValue={today} />
            <Field label={t("category")} htmlFor="ex-c">
              <Select id="ex-c" name="category" defaultValue="supplies">{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t(`expCat.${c}`)}</option>)}</Select>
            </Field>
            <TextField id="ex-s" name="supplier" label={t("supplier")} required maxLength={160} placeholder={t("supplierPh")} />
            <TextField id="ex-trn" name="supplierTrn" label={t("supplierTrn")} hint={t("billToTrnHint")} dir="ltr" maxLength={15} inputMode="numeric" />
            <TextField id="ex-inv" name="supplierInvoice" label={t("supplierInvoice")} maxLength={60} dir="ltr" />
            <TextField id="ex-t" name="total" label={t("expTotalPaid")} required inputMode="decimal" />
            <Field label={t("expVatMode")} htmlFor="ex-vm">
              <Select id="ex-vm" name="vatMode" defaultValue="standard"><option value="standard">{t("vatStandard")}</option><option value="amount">{t("vatAmount")}</option><option value="none">{t("vatNone")}</option></Select>
            </Field>
            <TextField id="ex-v" name="vat" label={t("vatAmountLabel")} hint={t("vatAmountHint")} inputMode="decimal" />
            <Field label={tb("method")} htmlFor="ex-m">
              <Select id="ex-m" name="method" defaultValue="bank_transfer">{["bank_transfer", "cash", "card", "cheque", "other"].map((x) => <option key={x} value={x}>{t(`expMethod.${x}`)}</option>)}</Select>
            </Field>
            <TextField id="ex-desc" name="description" label={t("description")} maxLength={500} />
            <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" name="fromDrawer" /> {t("fromDrawer")}</label>
          </div>
          <div><button type="submit" className={submitBtn}>{t("expRecord")}</button></div>
        </FinanceForm>
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("expList", { month: label })}</h2>
        {rows.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("expNone")}</p> : (
          <Table>
            <caption className="sr-only">{t("expList", { month: label })}</caption>
            <THead><TR><TH>{t("expNumber")}</TH><TH>{t("expDate")}</TH><TH>{t("supplier")}</TH><TH>{t("category")}</TH><TH className="text-end">{t("net")}</TH><TH className="text-end">{tb("vat")}</TH><TH className="text-end">{tb("total")}</TH><TH><span className="sr-only">{t("actions")}</span></TH></TR></THead>
            <TBody>{rows.map((e) => (
              <TR key={e.id} className={e.status === "voided" ? "opacity-60" : undefined}>
                <TD className="font-mono text-xs" dir="ltr">{e.number}{e.supplierInvoice ? <span className="block text-muted-foreground">{e.supplierInvoice}</span> : null}</TD>
                <TD className="whitespace-nowrap text-xs">{e.date}<span className="block text-muted-foreground">{e.staffName}</span></TD>
                <TD>{e.supplier}{e.supplierTrn ? <span className="block text-xs text-muted-foreground" dir="ltr">TRN {e.supplierTrn}</span> : null}
                  {e.description ? <span className="block text-xs text-muted-foreground">{e.description}</span> : null}</TD>
                <TD className="text-xs">{t(`expCat.${e.category}`)}<span className="block text-muted-foreground">{t(`expMethod.${e.method}`)}{e.fromDrawer ? ` · ${t("drawer")}` : ""}</span></TD>
                <TD className="text-end tabular-nums">{fmt(e.netMinor)}</TD>
                <TD className="text-end tabular-nums text-muted-foreground">{fmt(e.vatMinor)}</TD>
                <TD className="text-end font-semibold tabular-nums">{fmt(e.totalMinor)}</TD>
                <TD>{e.status === "voided" ? <><Badge tone="neutral">{t("voided")}</Badge><span className="block text-xs text-muted-foreground">{e.voidReason}</span></> : can(actor, "expenses.record") ? (
                  <MoreActions label={t("voidExpense")}>
                    <FinanceForm op="expense.void" back="app/finance/expenses" locale={locale} className="flex flex-wrap items-end gap-2" label={t("voidExpense")}>
                      <input type="hidden" name="expenseId" value={e.id} />
                      <TextField id={`xv-${e.id.slice(0, 8)}`} name="reason" label={tb("reason")} required maxLength={500} />
                      <button type="submit" className={smallBtn}>{t("voidExpense")}</button>
                    </FinanceForm>
                  </MoreActions>) : null}</TD>
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>
      <p className="text-xs text-muted-foreground">{t("expFootnote")}</p>
    </div>
  );
}
