import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { PortalNotice, type PortalSearch } from "@/components/portal/portal-ui";
import { Button } from "@/components/ui/button";
import { Field, Input, Panel } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { portalAction } from "@/modules/portal/server/actions";
import { requirePortalUser } from "@/modules/portal/server/auth";

export async function generateMetadata() {
  return { title: (await getTranslations("portal"))("joinTitle") };
}

/** D-064: a signed-in person becomes a customer of the venue (name + phone; e-mail from the account). */
export default async function JoinPage({ searchParams }: { searchParams: Promise<PortalSearch> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const { venues } = await requirePortalUser(locale);
  if (venues.some((v) => v.joined)) redirect(`/${locale}/account`);
  const t = await getTranslations("portal");
  return (
    <>
      <PortalNotice sp={await searchParams} />
      <h1 className="text-2xl font-semibold tracking-tight">{t("joinTitle")}</h1>
      {venues.length === 0 ? <Panel className="p-4 text-sm text-muted-foreground">{t("notOpen")}</Panel> : venues.map((v) => (
        <Panel key={v.organizationId} className="grid gap-3 p-4">
          <h2 className="font-semibold" dir="auto">{locale === "ar" ? v.nameAr : v.nameEn}</h2>
          {(locale === "ar" ? v.welcomeAr ?? v.welcomeEn : v.welcomeEn) ? <p className="text-sm text-muted-foreground" dir="auto">{locale === "ar" ? v.welcomeAr ?? v.welcomeEn : v.welcomeEn}</p> : null}
          <form action={portalAction} className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="op" value="join" />
            <input type="hidden" name="back" value="account/join" />
            <input type="hidden" name="org" value={v.organizationId} />
            <Field label={t("fullName")} htmlFor={`n-${v.organizationId}`}><Input id={`n-${v.organizationId}`} name="fullName" required minLength={2} maxLength={120} dir="auto" /></Field>
            <Field label={t("phone")} htmlFor={`p-${v.organizationId}`} hint={t("phoneHint")}><Input id={`p-${v.organizationId}`} name="phone" type="tel" required placeholder="+9715…" dir="ltr" /></Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="consent" className="size-4" /> {t("consent")}</label>
            <Button type="submit" variant="brand" className="sm:col-span-2" data-testid="portal-join">{t("join")}</Button>
          </form>
        </Panel>
      ))}
    </>
  );
}
