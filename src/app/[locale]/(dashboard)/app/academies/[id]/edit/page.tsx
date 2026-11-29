import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { AcademyForm } from "@/components/academies/academy-forms";
import { AcademyLogoManager } from "@/components/academies/academy-logo-manager";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { getAcademy } from "@/modules/academies/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("academies"))("form.editTitle") };
}

export default async function EditAcademyPage({ params }: { params: Promise<{ id: string }> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "academies.manage");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await getAcademy(actor, id);
  if (!data) notFound();
  if (data.academy.archivedAt) redirect(`/${locale}/app/academies/${id}`);
  const t = await getTranslations("academies");
  return (
    <div className="mx-auto grid max-w-4xl gap-5">
      <h1 className="text-2xl font-semibold tracking-tight">
        {t("form.editTitle")} · {data.academy.nameEn}
      </h1>
      <AcademyLogoManager
        academyId={data.academy.id}
        slug={data.academy.slug}
        name={locale === "ar" && data.academy.nameAr ? data.academy.nameAr : data.academy.nameEn}
        color={data.academy.color}
        logoMode={data.academy.logoMode}
        logoStoragePath={data.academy.logoStoragePath}
      />
      <AcademyForm locale={locale} academy={data.academy} cancelHref={`/${locale}/app/academies/${id}`} />
    </div>
  );
}
