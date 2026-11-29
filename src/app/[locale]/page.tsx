import { ArrowRightIcon, Building2Icon, CalendarRangeIcon, GraduationCapIcon, ShieldCheckIcon } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Image from "next/image";
import Link from "next/link";
import { locale as rootLocale } from "next/root-params";
import { Brand } from "@/components/shared/brand";
import { LanguageSwitch } from "@/components/shared/language-switch";
import { ThemeSwitcher } from "@/components/shared/theme-switcher";
import { Button } from "@/components/ui/button";
import { DOME_HERO_IMAGE, OG_IMAGE } from "@/lib/site";

export const metadata: Metadata = {
  openGraph: { images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", images: [OG_IMAGE.url] },
};

export default async function HomePage() {
  const locale = await rootLocale();
  const t = await getTranslations("home");

  const pillars = [
    { key: "operations", Icon: CalendarRangeIcon },
    { key: "academies", Icon: GraduationCapIcon },
    { key: "facilities", Icon: Building2Icon },
  ] as const;

  return (
    <div className="relative isolate flex min-h-dvh flex-col overflow-hidden bg-[#090909] text-white">
      {/* Full-screen cinematic Dome interior photograph */}
      <Image
        src={DOME_HERO_IMAGE}
        alt=""
        fill
        priority
        sizes="100vw"
        className="object-cover object-center"
      />
      {/* Layered dark overlays for high-contrast typography in both light and dark themes */}
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-b from-[#090909]/85 via-[#090909]/65 to-[#090909]/95"
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-r from-[#090909]/90 via-[#090909]/55 to-transparent rtl:bg-gradient-to-l"
      />
      {/* Restrained Al Wasl yellow top accent bar */}
      <span aria-hidden className="absolute inset-x-0 top-0 z-20 h-1 bg-brand" />

      {/* Global public header */}
      <header className="relative z-10 mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
        <Brand onDark />
        <div className="flex items-center gap-2">
          <div className="rounded-control border border-white/15 bg-black/45 px-1 backdrop-blur-xs">
            <LanguageSwitch className="rounded-control px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/10" />
          </div>
          <div className="rounded-control border border-white/15 bg-black/45 p-0.5 text-white backdrop-blur-xs [&_button]:text-white/80 [&_button:hover]:bg-white/10 [&_button:hover]:text-white [&_button[aria-pressed='true']]:bg-brand [&_button[aria-pressed='true']]:text-brand-foreground">
            <ThemeSwitcher />
          </div>
        </div>
      </header>

      {/* Main cinematic hero content */}
      <main id="main" className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col justify-center gap-10 px-5 py-12 sm:px-8 lg:py-16">
        <div className="grid max-w-2xl gap-5">
          <div className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-black/55 px-3 py-1 text-xs font-medium text-white/90 backdrop-blur-xs">
            <span className="size-1.5 rounded-full bg-brand" aria-hidden />
            <span>{t("locationBadge")}</span>
          </div>

          <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl">
            {t("title")}
          </h1>

          <p className="max-w-xl text-base leading-relaxed text-white/85 sm:text-lg">
            {t("subtitle")}
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button
              asChild
              variant="brand"
              size="lg"
              className="h-11 gap-2 px-6 text-sm font-semibold shadow-lg"
            >
              <Link href={`/${locale}/sign-in`}>
                <span>{t("staffSignIn")}</span>
                <ArrowRightIcon className="size-4 rtl:rotate-180" aria-hidden />
              </Link>
            </Button>

            <span className="inline-flex items-center gap-1.5 text-xs text-white/75">
              <ShieldCheckIcon className="size-4 text-brand" aria-hidden />
              {t("mfaNotice")}
            </span>
          </div>

          <p className="text-xs text-white/65">{t("notice")}</p>
        </div>

        {/* Restrained operational pillar cards */}
        <ul className="grid gap-3 pt-2 sm:grid-cols-3">
          {pillars.map(({ key, Icon }) => (
            <li
              key={key}
              className="grid gap-1.5 rounded-panel border border-white/12 bg-black/55 p-4 backdrop-blur-xs"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Icon className="size-4 shrink-0 text-brand" aria-hidden />
                <span>{t(`pillars.${key}.title`)}</span>
              </div>
              <p className="text-xs leading-relaxed text-white/75">
                {t(`pillars.${key}.body`)}
              </p>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
