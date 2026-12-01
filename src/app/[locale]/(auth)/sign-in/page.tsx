import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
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
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t("welcomeBack")}</h1>
        <p className="text-sm text-muted-foreground">{t("workspaceSubtitle")}</p>
      </div>
      <SignInForm locale={locale} next={next} />
      <p className="text-center text-sm text-muted-foreground">
        {(await getTranslations("portal"))("customerPrompt")}{" "}
        <Link href={`/${locale}/sign-up`} className="font-medium text-foreground underline" data-testid="customer-signup-link">{(await getTranslations("portal"))("createAccount")}</Link>
      </p>
    </div>
  );
}
