import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { TrainingCenter } from "@/components/guide/training-center";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { getTeamTrainingAnalytics } from "@/modules/guide/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("guide"))("center.title") };
}

export default async function TrainingCenterPage() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "dashboard.access");
  const teamAnalytics = await getTeamTrainingAnalytics(actor);

  return <TrainingCenter locale={locale} teamAnalytics={teamAnalytics} />;
}
