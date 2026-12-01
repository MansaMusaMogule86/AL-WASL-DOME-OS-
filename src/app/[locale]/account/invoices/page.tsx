import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { fmtMoney } from "@/components/portal/portal-ui";
import { Badge, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { requireCustomer } from "@/modules/portal/server/auth";
import { portalInvoices } from "@/modules/portal/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("portal"))("nav.invoices") };
}

export default async function PortalInvoices() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const c = await requireCustomer(locale);
  const t = await getTranslations("portal");
  const rows = await portalInvoices(c);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{t("nav.invoices")}</h1>
      <Panel className="overflow-x-auto p-2">
        {rows.length === 0 ? <p className="p-3 text-sm text-muted-foreground">{t("noInvoices")}</p> : (
          <Table>
            <THead><TR><TH>{t("invoiceNo")}</TH><TH>{t("date")}</TH><TH>{t("booking")}</TH><TH className="text-end">{t("vat")}</TH><TH className="text-end">{t("total")}</TH><TH>{t("statusCol")}</TH></TR></THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD className="font-mono text-xs" dir="ltr">{r.number}</TD>
                  <TD>{r.issueDate}</TD>
                  <TD dir="ltr">{r.bookingReference ?? "—"}</TD>
                  <TD className="text-end tabular">{fmtMoney(r.vatMinor, r.currency, locale)}</TD>
                  <TD className="text-end tabular font-medium">{fmtMoney(r.totalMinor, r.currency, locale)}</TD>
                  <TD><Badge tone="info">{t.has(`invoiceStatus.${r.status}`) ? t(`invoiceStatus.${r.status}`) : r.status}</Badge></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>
      <p className="text-xs text-muted-foreground">{t("invoiceHelp")}</p>
    </>
  );
}
