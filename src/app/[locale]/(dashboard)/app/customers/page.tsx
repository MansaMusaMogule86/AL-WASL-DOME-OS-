import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { CustomersForm } from "@/components/customers/form";
import { EmptyState } from "@/components/shared/states";
import { formGrid, SportsStatus, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Field, Input, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { searchCustomers } from "@/modules/customers/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("customers"))("title") };
}

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "customers.read");
  const t = await getTranslations("customers");
  const sp = await searchParams;
  const term = one(sp.q).slice(0, 60);
  const rows = await searchCustomers(actor, term);
  const manage = can(actor, "customers.manage");

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="customers-list">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <BookingNotice sp={sp} />
      <Panel className="p-4">
        <form method="get" className="flex flex-wrap items-end gap-2" role="search">
          <Field label={t("search")} htmlFor="c-q"><Input id="c-q" name="q" defaultValue={term} placeholder={t("searchHint")} className="w-72" /></Field>
          <button type="submit" className={submitBtn}>{t("searchBtn")}</button>
        </form>
      </Panel>
      {manage ? (
        <Panel className="p-4">
          <h2 className="mb-3 font-semibold">{t("new")}</h2>
          <CustomersForm op="customer.create" back="app/customers" locale={locale} className="grid gap-3">
            <div className={formGrid}>
              <TextField id="n-name" name="fullName" label={t("fields.name")} required maxLength={120} />
              <TextField id="n-phone" name="phone" type="tel" label={t("fields.phone")} placeholder="+9715…" dir="ltr" />
              <TextField id="n-email" name="email" type="email" label={t("fields.email")} dir="ltr" />
              <TextField id="n-dob" name="dob" type="date" label={t("fields.dob")} />
              <TextField id="n-notes" name="notes" label={t("fields.notes")} className="sm:col-span-3" maxLength={2000} />
              <Field label={t("fields.consent")} htmlFor="n-consent"><span className="flex h-9 items-center"><input id="n-consent" name="consent" type="checkbox" className="size-4 accent-[var(--brand)]" /></span></Field>
            </div>
            <div><button type="submit" className={submitBtn}>{t("create")}</button></div>
          </CustomersForm>
        </Panel>
      ) : null}
      <Panel>
        {rows.length === 0 ? <div className="p-4"><EmptyState title={term ? t("noMatch") : t("empty")} /></div> : (
          <Table>
            <caption className="sr-only">{t("title")}</caption>
            <THead><TR><TH>{t("fields.name")}</TH><TH>{t("fields.phone")}</TH><TH>{t("fields.email")}</TH><TH>{t("membership")}</TH><TH>{t("fields.status")}</TH></TR></THead>
            <TBody>
              {rows.map((c) => (
                <TR key={c.id}>
                  <TD><Link className="font-medium underline-offset-4 hover:underline" href={`/${locale}/app/customers/${c.id}`}>{c.name}</Link></TD>
                  <TD dir="ltr">{c.phone ?? "—"}</TD><TD dir="ltr">{c.email ?? "—"}</TD>
                  <TD>{c.plan ?? "—"}</TD><TD><SportsStatus value={c.status} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>
    </div>
  );
}
