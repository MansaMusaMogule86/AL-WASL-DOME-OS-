import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { ResetRequestForm } from "./reset-form";

export async function generateMetadata() {
  const t = await getTranslations("auth");
  return { title: t("resetTitle") };
}

export default async function ResetPasswordPage() {
  const locale = (await rootLocale()) as "en" | "ar";
  const t = await getTranslations("auth");
  return (
    <div className="grid gap-5">
      <div className="grid gap-1">
        <h1 className="text-xl font-semibold">{t("resetTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("resetSubtitle")}</p>
      </div>
      <ResetRequestForm locale={locale} />
      <Link href={`/${locale}/sign-in`} className="text-sm underline-offset-4 hover:underline">
        {t("backToSignIn")}
      </Link>
    </div>
  );
}
