import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import type { Search } from "@/components/bookings/ops-ui";
import { CompetitionList } from "@/components/sports/competition-list";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";

export async function generateMetadata() {
  return { title: (await getTranslations("sports.tournaments"))("title") };
}

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "sports.read");
  return <CompetitionList actor={actor} locale={locale} format="knockout" sp={await searchParams} />;
}
