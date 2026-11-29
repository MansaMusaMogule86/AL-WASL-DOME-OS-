import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { LanguageSwitch } from "@/components/shared/language-switch";
import { ThemeSwitcher } from "@/components/shared/theme-switcher";
import { Badge, Panel } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { requireStaff } from "@/lib/auth/actor";

export async function generateMetadata() {
  return { title: (await getTranslations("prefs"))("title") };
}

/** Personal preferences: appearance, language, profile and MFA status. No backend changes. */
export default async function PreferencesPage() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await requireStaff(locale);
  const t = await getTranslations("prefs");
  const org = actor.organization;
  return (
    <div className="grid max-w-3xl gap-5">
      <h1 className="text-[28px] font-semibold tracking-tight">{t("title")}</h1>
      <Panel id="appearance" className="grid gap-3 p-5">
        <h2 className="text-base font-semibold">{t("appearance")}</h2>
        <p className="text-sm text-muted-foreground">{t("appearanceHint")}</p>
        <ThemeSwitcher size="lg" className="w-fit" />
      </Panel>
      <Panel className="grid gap-3 p-5">
        <h2 className="text-base font-semibold">{t("language")}</h2>
        <LanguageSwitch className="w-fit rounded-control border px-3 py-1.5 text-sm font-medium hover:bg-muted" />
      </Panel>
      <Panel id="profile" className="grid gap-3 p-5">
        <h2 className="text-base font-semibold">{t("profile")}</h2>
        <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
          <dt className="text-muted-foreground">{t("email")}</dt>
          <dd><bdi dir="ltr">{actor.email}</bdi></dd>
          <dt className="text-muted-foreground">{t("role")}</dt>
          <dd>{locale === "ar" ? org.roleNameAr : org.roleNameEn}</dd>
          <dt className="text-muted-foreground">{t("organization")}</dt>
          <dd>{locale === "ar" ? org.displayNameAr : org.displayNameEn}</dd>
        </dl>
      </Panel>
      <Panel id="security" className="grid gap-3 p-5">
        <h2 className="text-base font-semibold">{t("security")}</h2>
        <p className="flex items-center gap-2 text-sm">
          <Badge tone="success">MFA</Badge>
          {t("mfa")}
        </p>
      </Panel>
    </div>
  );
}
