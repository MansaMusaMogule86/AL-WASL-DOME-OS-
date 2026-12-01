import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { getVerifiedClaims } from "@/lib/auth/actor";
import { SignUpForm } from "./sign-up-form";

export async function generateMetadata() {
  return { title: (await getTranslations("portal"))("signUpTitle") };
}

/** D-064: customers create an account here (staff are invited, never sign up). */
export default async function SignUpPage() {
  const locale = (await rootLocale()) as "en" | "ar";
  if (await getVerifiedClaims()) redirect(`/${locale}/account`);
  const t = await getTranslations("portal");
  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t("signUpTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("signUpSubtitle")}</p>
      </div>
      <SignUpForm locale={locale} />
      <p className="text-center text-sm text-muted-foreground">
        {t("haveAccount")} <Link href={`/${locale}/sign-in?next=/${locale}/account`} className="font-medium text-foreground underline">{t("signInLink")}</Link>
      </p>
    </div>
  );
}
