"use client";

import { useLocale, useTranslations } from "next-intl";
import { usePathname } from "next/navigation";
import { LOCALE_COOKIE, splitLocale, type Locale } from "@/i18n/config";

/** Switches between English and Arabic, preserving the current path. */
export function LanguageSwitch({ className }: { className?: string }) {
  const locale = useLocale() as Locale;
  const t = useTranslations("nav");
  const pathname = usePathname();
  const other: Locale = locale === "ar" ? "en" : "ar";
  const { rest } = splitLocale(pathname);
  const href = `/${other}${rest === "/" ? "" : rest}`;
  return (
    <a
      href={href}
      lang={other}
      hrefLang={other}
      className={className ?? "text-sm font-medium underline-offset-4 hover:underline"}
      onClick={() => {
        document.cookie = `${LOCALE_COOKIE}=${other}; path=/; max-age=31536000; samesite=lax`;
      }}
    >
      {t("language")}
    </a>
  );
}
