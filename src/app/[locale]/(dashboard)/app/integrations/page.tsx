import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { Alert, Badge, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.integrations") };
}

/**
 * Approved-integration status (module 24). Read-only and static on purpose: no provider is authorized yet
 * (CLAUDE.md rule 13: no live merchant/API connections without written authorization), so every entry is
 * "not connected" with its blocking decision. Nothing here talks to a provider or stores a credential.
 */
const INTEGRATIONS = [
  { key: "payments", blocker: "d010" },
  { key: "gmail", blocker: "authorization" },
  { key: "whatsapp", blocker: "authorization" },
  { key: "playo", blocker: "authorization" },
  { key: "tickets", blocker: "native" },
] as const;

export default async function IntegrationsPage() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  await authorize(locale, "organization.settings");
  const t = await getTranslations("admin");

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={t("integrations.title")} subtitle={t("integrations.subtitle")} />
      <Alert tone="info">{t("integrations.note")}</Alert>
      <Panel className="overflow-x-auto" data-tour="integrations-table">
        <Table>
          <THead>
            <TR>
              <TH>{t("integrations.name")}</TH>
              <TH>{t("integrations.purpose")}</TH>
              <TH>{t("integrations.status")}</TH>
              <TH>{t("integrations.blocker")}</TH>
            </TR>
          </THead>
          <TBody>
            {INTEGRATIONS.map((i) => (
              <TR key={i.key}>
                <TD className="whitespace-nowrap font-medium">{t(`integrations.items.${i.key}.name`)}</TD>
                <TD>{t(`integrations.items.${i.key}.purpose`)}</TD>
                <TD><Badge dot tone="neutral">{t("integrations.notConnected")}</Badge></TD>
                <TD className="text-muted-foreground">{t(`integrations.blockers.${i.blocker}`)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Panel>
    </div>
  );
}
