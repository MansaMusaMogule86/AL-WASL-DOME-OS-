import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { ContractForm } from "@/components/academies/contract-form";
import { OpsNotice, type Search } from "@/components/academies/ops-ui";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { listAcademySummaries } from "@/modules/academies/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("academyOps"))("contracts.new") };
}

export default async function NewContractPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "academies.manage");
  const t = await getTranslations("academyOps");
  const academies = await listAcademySummaries(actor, 200);
  return (
    <div className="grid w-full min-w-0 max-w-4xl grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={t("contracts.new")} subtitle={t("contracts.newSubtitle")} />
      <OpsNotice sp={await searchParams} />
      <Panel className="p-5">
        <ContractForm locale={locale} academies={academies} />
      </Panel>
    </div>
  );
}
