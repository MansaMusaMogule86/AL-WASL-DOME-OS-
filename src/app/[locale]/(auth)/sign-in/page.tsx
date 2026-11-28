import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getVerifiedClaims } from "@/lib/auth/actor";
import { safeNextPath } from "@/lib/auth/gate";
import { SignInForm } from "./sign-in-form";

export async function generateMetadata() {
  const t = await getTranslations("auth");
  return { title: t("signInTitle") };
}

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const locale = (await rootLocale()) as "en" | "ar";
  const { next } = await searchParams;
  if (await getVerifiedClaims()) redirect(safeNextPath(next, locale));
  const t = await getTranslations("auth");
  return (
    <div className="grid gap-5">
      <div className="grid gap-1">
        <h1 className="text-xl font-semibold">{t("signInTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("signInSubtitle")}</p>
      </div>
      <SignInForm locale={locale} next={next} />
      <Link href={`/${locale}/reset-password`} className="text-sm underline-offset-4 hover:underline">
        {t("forgotPassword")}
      </Link>
    </div>
  );
}
