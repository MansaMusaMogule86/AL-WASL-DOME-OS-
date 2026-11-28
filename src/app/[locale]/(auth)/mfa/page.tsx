import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { redirect } from "next/navigation";
import { getVerifiedClaims } from "@/lib/auth/actor";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { MfaEnroll, MfaVerify } from "./mfa-forms";

export async function generateMetadata() {
  const t = await getTranslations("mfa");
  return { title: t("verifyTitle") };
}

export default async function MfaPage() {
  const locale = (await rootLocale()) as "en" | "ar";
  const claims = await getVerifiedClaims();
  if (!claims) redirect(`/${locale}/sign-in`);
  if (claims.aal === "aal2") redirect(`/${locale}/app`);

  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.mfa.listFactors();
  const verified = data?.totp?.find((f) => f.status === "verified");
  const t = await getTranslations("mfa");

  return (
    <div className="grid gap-5">
      <div className="grid gap-1">
        <h1 className="text-xl font-semibold">{verified ? t("verifyTitle") : t("enrollTitle")}</h1>
        <p className="text-sm text-muted-foreground">{verified ? t("verifyIntro") : t("enrollIntro")}</p>
      </div>
      {verified ? <MfaVerify locale={locale} factorId={verified.id} /> : <MfaEnroll locale={locale} />}
    </div>
  );
}
