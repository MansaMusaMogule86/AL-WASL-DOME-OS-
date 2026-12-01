import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import type { Search } from "@/components/bookings/ops-ui";
import { MessageDesk } from "@/components/marketing/message-desk";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";

export async function generateMetadata() {
  return { title: (await getTranslations("marketing"))("inboxTitle") };
}

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "communications.read");
  return <MessageDesk actor={actor} locale={locale} channel="email" sp={await searchParams} />;
}
