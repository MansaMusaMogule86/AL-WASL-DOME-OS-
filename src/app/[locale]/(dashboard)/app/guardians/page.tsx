import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { EmptyState } from "@/components/shared/states";
import { Badge, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { listGuardianLinks } from "@/modules/customers/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("customers"))("guardiansTitle") };
}

/** All parent/guardian ↔ child links. Links are added on a customer's profile (Family section). */
export default async function GuardiansPage() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "customers.read");
  const t = await getTranslations("customers");
  const rows = await listGuardianLinks(actor);
  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="guardians-list">
      <PageHeader title={t("guardiansTitle")} subtitle={t("guardiansSubtitle")} />
      <Panel>
        {rows.length === 0 ? <div className="p-4"><EmptyState title={t("noFamily")} description={t("guardiansHint")} /></div> : (
          <Table>
            <caption className="sr-only">{t("guardiansTitle")}</caption>
            <THead><TR><TH>{t("guardianCol")}</TH><TH>{t("relationLabel")}</TH><TH>{t("childCol")}</TH><TH>{t("canPickUp")}</TH></TR></THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id} className={r.active ? undefined : "opacity-60"}>
                  <TD><Link className="font-medium underline-offset-4 hover:underline" href={`/${locale}/app/customers/${r.guardianId}`}>{r.guardian}</Link>
                    {r.guardianPhone ? <span dir="ltr" className="block text-xs text-muted-foreground">{r.guardianPhone}</span> : null}</TD>
                  <TD>{t(`relation.${r.relation}`)}</TD>
                  <TD><Link className="underline-offset-4 hover:underline" href={`/${locale}/app/customers/${r.dependentId}`}>{r.dependent}</Link></TD>
                  <TD>{r.canPickUp ? <Badge tone="info">{t("yes")}</Badge> : "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>
    </div>
  );
}
