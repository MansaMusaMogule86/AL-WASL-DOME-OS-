import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { IntelligenceWorkspace } from "@/components/intelligence/workspace";
import { PageHeader } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";

export async function generateMetadata() {
  return { title: (await getTranslations("intelligence"))("title") };
}

/** D-062: Al Wasl Intelligence — Claude over typed, permission-checked tools; every change needs a staff confirmation. */
export default async function IntelligencePage() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  await authorize(locale, "dashboard.access");
  const t = await getTranslations("intelligence");
  const suggestions = ["s1", "s2", "s3", "s4", "s5", "s6"].map((k) => t(`suggestions.${k}`));
  return (
    <div className="grid gap-4">
      <PageHeader title={t("title")} subtitle={t("description")} />
      <IntelligenceWorkspace locale={locale} suggestions={suggestions} />
    </div>
  );
}
