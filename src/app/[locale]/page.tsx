import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import type { Metadata } from "next";
import { Brand } from "@/components/shared/brand";
import { LanguageSwitch } from "@/components/shared/language-switch";
import { Button } from "@/components/ui/button";
import { OG_IMAGE } from "@/lib/site";

export const metadata: Metadata = {
  openGraph: { images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", images: [OG_IMAGE.url] },
};

export default async function HomePage() {
  const locale = await rootLocale();
  const t = await getTranslations("home");
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center gap-6 px-6">
      <div className="flex items-center justify-between">
        <Brand />
        <LanguageSwitch />
      </div>
      <h1 className="text-3xl font-semibold tracking-tight">{t("title")}</h1>
      <p className="text-lg text-muted-foreground">{t("subtitle")}</p>
      <p className="text-sm text-muted-foreground">{t("notice")}</p>
      <div>
        <Button asChild>
          <Link href={`/${locale}/sign-in`}>{t("staffSignIn")}</Link>
        </Button>
      </div>
    </main>
  );
}
