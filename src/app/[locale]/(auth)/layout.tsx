import { ShieldCheckIcon } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Image from "next/image";
import type { ReactNode } from "react";
import { LanguageSwitch } from "@/components/shared/language-switch";
import { ThemeSwitcher } from "@/components/shared/theme-switcher";
import { BRANDING, OG_IMAGE } from "@/lib/site";

// Sign-in, MFA, password recovery/reset and invitation pages share the official Al Wasl OG artwork & metadata.
export const metadata: Metadata = {
  openGraph: { images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", images: [OG_IMAGE.url] },
};

/**
 * Shared authentication layout — single centred column (CLAUDE.md "Branding assets"; replaces the split screen):
 * minimal header (language + theme) → OG artwork (whole, aspect kept, on black) → centred card (max 420px)
 * → secure-access note → footer. The artwork carries the brand, so there is no second logo.
 * Artwork width also follows viewport height so a laptop screen shows everything without scrolling;
 * shorter screens and tall forms (MFA QR, validation) scroll naturally.
 */
export default async function AuthLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations("auth");

  // #0c0c0b = the artwork's own edge colour, so the image blends into the page.
  return (
    <div className="flex min-h-dvh flex-col bg-[#0c0c0b] text-white">
      <header className="flex items-center justify-end gap-2 px-4 py-3 sm:px-6">
        <LanguageSwitch className="inline-flex min-h-10 items-center rounded-control border border-white/15 px-3 text-xs font-medium text-white hover:bg-white/10 sm:min-h-9" />
        <div className="rounded-control border border-white/15 p-0.5 text-white [&>div]:border-0 [&>div]:p-0 [&_button]:text-white/80 [&_button:hover]:bg-white/10 [&_button:hover]:text-white [&_button[aria-pressed='true']]:bg-brand [&_button[aria-pressed='true']]:text-brand-foreground">
          <ThemeSwitcher />
        </div>
      </header>

      <main id="main" className="flex flex-1 flex-col items-center justify-center gap-5 px-4 pb-6 sm:gap-6">
        <div className="relative aspect-[1200/630] w-[clamp(18rem,calc((100dvh-35rem)*1.9),37.5rem)] max-w-full">
          <Image
            src={BRANDING.authenticationArtwork}
            alt={OG_IMAGE.alt}
            fill
            priority
            sizes="(max-width: 640px) 100vw, 600px"
            className="object-contain"
          />
        </div>

        <div data-testid="auth-card" className="w-full max-w-[420px] rounded-panel border bg-surface-raised p-6 text-foreground shadow-card sm:p-7 dark:border-white/10 dark:bg-[#141414]">
          {children}
        </div>

        <p className="inline-flex items-center gap-1.5 text-center text-xs text-white/60">
          <ShieldCheckIcon className="size-3.5 shrink-0 text-brand" aria-hidden />
          <span>{t("secureStaffAccess")}</span>
        </p>
      </main>

      <footer className="px-4 pb-4 text-center text-[11px] text-white/60">
        {t("footer", { year: new Date().getFullYear() })}
      </footer>
    </div>
  );
}
