import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { PortalNotice, type PortalSearch } from "@/components/portal/portal-ui";
import { Button } from "@/components/ui/button";
import { Field, Input, Panel } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { portalAction } from "@/modules/portal/server/actions";
import { requireCustomer } from "@/modules/portal/server/auth";
import { portalMe } from "@/modules/portal/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("portal"))("nav.profile") };
}

export default async function PortalProfile({ searchParams }: { searchParams: Promise<PortalSearch> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const c = await requireCustomer(locale);
  const t = await getTranslations("portal");
  const me = await portalMe(c);
  return (
    <>
      <PortalNotice sp={await searchParams} />
      <h1 className="text-2xl font-semibold tracking-tight">{t("nav.profile")}</h1>
      <Panel className="p-4">
        <form action={portalAction} className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="op" value="profile" />
          <input type="hidden" name="back" value="account/profile" />
          <Field label={t("fullName")} htmlFor="fullName"><Input id="fullName" name="fullName" defaultValue={me.customer.full_name} required minLength={2} maxLength={120} dir="auto" /></Field>
          <Field label={t("phone")} htmlFor="phone" hint={t("phoneHint")}><Input id="phone" name="phone" type="tel" defaultValue={me.customer.phone ?? ""} required dir="ltr" /></Field>
          <Field label={t("email")} htmlFor="email"><Input id="email" value={me.customer.email ?? c.email ?? ""} readOnly disabled dir="ltr" /></Field>
          <label className="flex items-center gap-2 self-end text-sm">
            <input type="checkbox" name="consent" defaultChecked={me.customer.marketing_consent} className="size-4" /> {t("consent")}
          </label>
          <Button type="submit" variant="brand" className="sm:col-span-2">{t("save")}</Button>
        </form>
      </Panel>
      <Panel className="grid gap-2 p-4 text-sm">
        <h2 className="font-semibold">{t("family")}</h2>
        {me.family.length === 0 ? <p className="text-muted-foreground">{t("noFamily")}</p> : (
          <ul className="grid gap-1">
            {me.family.map((f, i) => <li key={i} dir="auto">{f.name} · {t(`side.${f.side}`)} ({f.relation})</li>)}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">{t("familyHelp")}</p>
      </Panel>
    </>
  );
}
