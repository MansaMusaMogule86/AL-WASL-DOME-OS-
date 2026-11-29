import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import type { ReactNode } from "react";
import { Brand } from "@/components/shared/brand";
import { LanguageSwitch } from "@/components/shared/language-switch";
import { Button } from "@/components/ui/button";
import { isLocale } from "@/i18n/config";
import { signOutAction } from "@/modules/authentication/actions";
import { requireOrganizer } from "@/modules/organizer/server/auth";

/** Separate, minimal layout for game organizers (non-staff): no staff navigation, no dashboard data. */
export default async function OrganizerLayout({ children }: { children: ReactNode }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const o = await requireOrganizer(locale);
  const t = await getTranslations("organizer");
  const tn = await getTranslations("nav");
  const orgName = locale === "ar" ? o.organization.displayNameAr : o.organization.displayNameEn;
  return (
    <div className="min-h-dvh bg-background">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div className="flex items-center gap-3">
          <Brand />
          <span className="text-sm text-muted-foreground">{t("portal")} · {orgName}</span>
          {o.organization.isDemo ? <span className="rounded-control border border-warning/40 px-2 py-0.5 text-xs text-warning">DEMO</span> : null}
        </div>
        <div className="flex items-center gap-2">
          <LanguageSwitch className="rounded-control px-2 py-1.5 text-sm font-medium hover:bg-muted" />
          <form action={signOutAction}>
            <input type="hidden" name="locale" value={locale} />
            <Button type="submit" variant="outline" size="sm">{tn("signOut")}</Button>
          </form>
        </div>
      </header>
      <main id="main" className="mx-auto grid w-full max-w-5xl gap-5 px-4 py-6">{children}</main>
    </div>
  );
}
