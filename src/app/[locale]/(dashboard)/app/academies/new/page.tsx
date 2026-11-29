import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { AcademyForm } from "@/components/academies/academy-forms";
import { Alert } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";

export async function generateMetadata() {
  return { title: (await getTranslations("academies"))("form.createTitle") };
}

export default async function NewAcademyPage() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  await authorize(locale, "academies.manage");
  const t = await getTranslations("academies");
  return (
    <div className="mx-auto grid max-w-4xl gap-5">
      <h1 className="text-2xl font-semibold tracking-tight">{t("form.createTitle")}</h1>
      <Alert>{t("researchNotice")}</Alert>
      <AcademyForm locale={locale} cancelHref={`/${locale}/app/academies/directory`} />
    </div>
  );
}
