import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { redirect } from "next/navigation";
import { getVerifiedClaims } from "@/lib/auth/actor";
import { UpdatePasswordForm } from "../reset-password/reset-form";

export async function generateMetadata() {
  const t = await getTranslations("auth");
  return { title: t("updatePasswordTitle") };
}

export default async function UpdatePasswordPage() {
  const locale = (await rootLocale()) as "en" | "ar";
  if (!(await getVerifiedClaims())) redirect(`/${locale}/sign-in`);
  const t = await getTranslations("auth");
  return (
    <div className="grid gap-5">
      <h1 className="text-xl font-semibold">{t("updatePasswordTitle")}</h1>
      <UpdatePasswordForm locale={locale} />
    </div>
  );
}
