import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { locale as rootLocale } from "next/root-params";
import type { ReactNode } from "react";
import { Brand } from "@/components/shared/brand";
import { LanguageSwitch } from "@/components/shared/language-switch";
import { ThemeSwitcher } from "@/components/shared/theme-switcher";
import { DOME_HERO_IMAGE, OG_IMAGE } from "@/lib/site";

// Sign-in, MFA, password recovery and invitation pages share the brand and the link preview.
export const metadata: Metadata = {
  openGraph: { images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", images: [OG_IMAGE.url] },
};

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const locale = await rootLocale();

  return (
    <div className="relative isolate flex min-h-dvh flex-col overflow-hidden bg-surface">
      {/* Subtle Dome interior backdrop with theme-aware scrim */}
      <Image
        src={DOME_HERO_IMAGE}
        alt=""
        fill
        priority
        sizes="100vw"
        className="object-cover object-center opacity-25 dark:opacity-35"
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-b from-background/90 via-background/80 to-background/95 dark:from-[#090909]/88 dark:via-[#090909]/78 dark:to-[#090909]/95"
      />
      <span aria-hidden className="absolute inset-x-0 top-0 z-20 h-1 bg-brand" />

      <header className="relative z-10 mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <Link href={`/${locale}`} className="rounded-control focus-visible:outline-2 focus-visible:outline-ring">
          <Brand />
        </Link>
        <div className="flex items-center gap-2">
          <LanguageSwitch className="rounded-control border bg-surface-raised/85 px-2.5 py-1.5 text-xs font-medium hover:bg-muted" />
          <ThemeSwitcher />
        </div>
      </header>

      <main id="main" className="relative z-10 flex flex-1 items-start justify-center px-4 pt-[7vh] pb-16">
        <div className="relative w-full max-w-sm overflow-hidden rounded-panel border bg-surface-raised/95 p-6 shadow-lg backdrop-blur-xs">
          <span aria-hidden className="absolute inset-x-0 top-0 h-0.5 bg-brand" />
          {children}
        </div>
      </main>
    </div>
  );
}
