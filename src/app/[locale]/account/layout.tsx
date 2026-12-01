import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import type { ReactNode } from "react";
import { Brand } from "@/components/shared/brand";
import { LanguageSwitch } from "@/components/shared/language-switch";
import { Button } from "@/components/ui/button";
import { isLocale } from "@/i18n/config";
import { signOutAction } from "@/modules/authentication/actions";
import { requirePortalUser } from "@/modules/portal/server/auth";

/** D-064: customer portal shell — separate from the staff app; no staff navigation or data. */
export default async function AccountLayout({ children }: { children: ReactNode }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const { venues } = await requirePortalUser(locale);
  const t = await getTranslations("portal");
  const tn = await getTranslations("nav");
  const venue = venues.find((v) => v.joined);
  const links = [["account", "home"], ["account/book", "book"], ["account/bookings", "bookings"], ["account/invoices", "invoices"], ["account/profile", "profile"]] as const;
  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <Brand />
            {venue ? <span className="truncate text-sm text-muted-foreground">{locale === "ar" ? venue.nameAr : venue.nameEn}</span> : null}
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitch className="rounded-control px-2 py-1.5 text-sm font-medium hover:bg-muted" />
            <form action={signOutAction}>
              <input type="hidden" name="locale" value={locale} />
              <Button type="submit" variant="outline" size="sm">{tn("signOut")}</Button>
            </form>
          </div>
        </div>
        {venue ? (
          <nav aria-label={t("navLabel")} className="mx-auto flex w-full max-w-5xl gap-1 overflow-x-auto px-4 pb-2 text-sm">
            {links.map(([href, key]) => (
              <Link key={key} href={`/${locale}/${href}`} className="shrink-0 rounded-control px-3 py-1.5 font-medium hover:bg-muted" data-testid={`portal-nav-${key}`}>
                {t(`nav.${key}`)}
              </Link>
            ))}
          </nav>
        ) : null}
      </header>
      <main id="main" className="mx-auto grid w-full max-w-5xl gap-5 px-4 py-6">{children}</main>
    </div>
  );
}
