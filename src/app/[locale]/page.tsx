import { ArrowRightIcon } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Image from "next/image";
import Link from "next/link";
import { locale as rootLocale } from "next/root-params";
import { Brand } from "@/components/shared/brand";
import { LanguageSwitch } from "@/components/shared/language-switch";
import { ThemeSwitcher } from "@/components/shared/theme-switcher";
import { Button } from "@/components/ui/button";
import { BRANDING, OG_IMAGE } from "@/lib/site";

export const metadata: Metadata = {
  openGraph: { images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", images: [OG_IMAGE.url] },
};

/**
 * Public landing: the official OG artwork is the centrepiece (whole image, never cropped or darkened) on seamless black,
 * plus the staff sign-in entry, language and theme controls. The Dome interior photo belongs to the dashboard only.
 */
export default async function HomePage() {
  const locale = await rootLocale();
  const t = await getTranslations("home");

  return (
    <div className="flex min-h-dvh flex-col bg-[#090909] text-white">
      <header className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
        <Brand onDark />
        <div className="flex items-center gap-2">
          <div className="rounded-control border border-white/15 px-1">
            <LanguageSwitch className="rounded-control px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/10" />
          </div>
          <div className="rounded-control border border-white/15 p-0.5 text-white [&_button]:text-white/80 [&_button:hover]:bg-white/10 [&_button:hover]:text-white [&_button[aria-pressed='true']]:bg-brand [&_button[aria-pressed='true']]:text-brand-foreground">
            <ThemeSwitcher />
          </div>
        </div>
      </header>

      <main id="main" className="flex flex-1 flex-col items-center justify-center gap-8 px-4 pb-12 sm:px-8">
        {/* The artwork already carries the title; the heading is for assistive technology only. */}
        <h1 className="sr-only">{t("title")}</h1>
        <div className="relative aspect-[1200/630] w-full max-w-[1200px]">
          <Image
            src={BRANDING.landingArtwork}
            alt={OG_IMAGE.alt}
            fill
            priority
            sizes="(max-width: 1240px) 100vw, 1200px"
            className="object-contain object-center"
          />
        </div>
        <Button asChild variant="brand" size="lg" className="h-11 gap-2 px-6 text-sm font-semibold">
          <Link href={`/${locale}/sign-in`}>
            <span>{t("staffSignIn")}</span>
            <ArrowRightIcon className="size-4 rtl:rotate-180" aria-hidden />
          </Link>
        </Button>
      </main>
    </div>
  );
}
