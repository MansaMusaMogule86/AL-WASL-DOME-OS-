import { ShieldCheckIcon } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Image from "next/image";
import Link from "next/link";
import { locale as rootLocale } from "next/root-params";
import type { ReactNode } from "react";
import { Brand } from "@/components/shared/brand";
import { LanguageSwitch } from "@/components/shared/language-switch";
import { ThemeSwitcher } from "@/components/shared/theme-switcher";
import { BRANDING, OG_IMAGE } from "@/lib/site";

// Sign-in, MFA, password recovery and invitation pages share the official Al Wasl OG artwork & metadata.
export const metadata: Metadata = {
  openGraph: { images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", images: [OG_IMAGE.url] },
};

/**
 * Shared Authentication Layout:
 * - Desktop (lg+): 60% pure-black left showcase displaying /branding/og-image.png (object-contain, never cropped)
 *   and 40% right authentication workspace with crest, form, language & theme switchers.
 * - Mobile (<lg): Compact panoramic OG artwork banner above the centered form.
 * - Assets come from BRANDING (src/lib/site.ts); the dashboard hero photo is never used here.
 */
export default async function AuthLayout({ children }: { children: ReactNode }) {
  const locale = await rootLocale();
  const t = await getTranslations("auth");

  return (
    <div className="grid min-h-dvh w-full overflow-x-clip bg-background lg:grid-cols-[3fr_2fr]">
      {/* Left 60% desktop / top mobile panoramic artwork panel — always pure black in every theme */}
      <section
        aria-label={OG_IMAGE.alt}
        className="relative flex items-center justify-center bg-[#090909] p-4 sm:p-6 lg:min-h-dvh lg:p-10"
      >
        <div className="relative aspect-[1200/630] w-full max-w-[920px]">
          <Image
            src={BRANDING.authenticationArtwork}
            alt={OG_IMAGE.alt}
            fill
            priority
            sizes="(max-width: 1024px) 100vw, 60vw"
            className="object-contain object-center"
          />
        </div>
      </section>

      {/* Right 40% authentication workspace */}
      <div className="flex min-w-0 flex-col border-t bg-background lg:min-h-dvh lg:border-s lg:border-t-0 dark:bg-[#090909]">
        {/* Top utility bar: language & theme controls */}
        <header className="flex items-center justify-between gap-3 px-5 py-4 sm:px-8">
          <Link href={`/${locale}`} className="rounded-control focus-visible:outline-2 focus-visible:outline-ring">
            <Brand />
          </Link>
          <div className="flex items-center gap-2">
            <LanguageSwitch className="rounded-control border bg-surface-raised px-2.5 py-1.5 text-xs font-medium hover:bg-muted" />
            <ThemeSwitcher />
          </div>
        </header>

        {/* Vertically and horizontally centered form container (max 420px) */}
        <main id="main" className="flex flex-1 flex-col items-center justify-center px-5 py-6 sm:px-8 lg:py-8">
          <div className="w-full max-w-[420px] rounded-panel border bg-surface-raised p-6 sm:p-7 dark:bg-[#141414]">
            {children}
          </div>

          <p className="mt-5 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheckIcon className="size-3.5 shrink-0 text-brand" aria-hidden />
            <span>{t("secureStaffAccess")}</span>
          </p>
        </main>
      </div>
    </div>
  );
}
