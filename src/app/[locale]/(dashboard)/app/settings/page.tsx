import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { Alert, Field, Input, PageHeader, Panel, Select } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { saveSettingsAction } from "@/modules/administration/server/actions";
import { getOrgSettings } from "@/modules/administration/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.settings") };
}

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Business settings (module 24). Only organization.settings holders (owner) can open or change them; changes are audited. */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "organization.settings");
  const t = await getTranslations("admin");
  const sp = await searchParams;
  const s = await getOrgSettings(actor);
  const error = one(sp.error);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={t("settings.title")} subtitle={t("settings.subtitle")} />
      {error ? <Alert tone="danger" role="alert">{t.has(`errors.${error}`) ? t(`errors.${error}`) : t("errors.generic")}</Alert> : null}
      {one(sp.ok) ? <Alert tone="success">{t("settings.saved")}</Alert> : null}
      {!s ? (
        <Alert tone="warning">{t("settings.missing")}</Alert>
      ) : (
        <>
          <Panel className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <ReadOnly label={t("settings.legalName")} value={s.legalName} />
            <ReadOnly label={t("settings.timezone")} value={s.timezone} />
            <ReadOnly label={t("settings.currency")} value={s.currency} />
            <ReadOnly label={t("settings.trn")} value={s.trn ?? t("settings.notSet")} />
            <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-4">{t("settings.fixedNote")}</p>
          </Panel>
          <Panel className="p-4" data-tour="settings-form">
            <form action={saveSettingsAction} className="grid max-w-2xl gap-4 sm:grid-cols-2">
              <input type="hidden" name="locale" value={locale} />
              <Field label={t("settings.slot")} htmlFor="bookingSlotMinutes" hint={t("settings.slotHint")}>
                <Select id="bookingSlotMinutes" name="bookingSlotMinutes" defaultValue={String(s.bookingSlotMinutes)}>
                  {[15, 30, 60].map((n) => <option key={n} value={n}>{t("settings.minutes", { count: n })}</option>)}
                </Select>
              </Field>
              <Field label={t("settings.hold")} htmlFor="holdTtlSeconds" hint={t("settings.holdHint")}>
                <Input id="holdTtlSeconds" name="holdTtlSeconds" type="number" min={60} max={3600} step={30} defaultValue={s.holdTtlSeconds} required />
              </Field>
              <Field label={t("settings.defaultLocale")} htmlFor="localeDefault">
                <Select id="localeDefault" name="localeDefault" defaultValue={s.localeDefault}>
                  <option value="en">English</option>
                  <option value="ar">العربية</option>
                </Select>
              </Field>
              <span />
              <Field label={t("settings.invoicePrefix")} htmlFor="invoicePrefix" hint={t("settings.prefixHint")}>
                <Input id="invoicePrefix" name="invoicePrefix" defaultValue={s.invoicePrefix} pattern="[A-Z0-9-]{1,12}" required dir="ltr" />
              </Field>
              <Field label={t("settings.receiptPrefix")} htmlFor="receiptPrefix" hint={t("settings.prefixHint")}>
                <Input id="receiptPrefix" name="receiptPrefix" defaultValue={s.receiptPrefix} pattern="[A-Z0-9-]{1,12}" required dir="ltr" />
              </Field>
              <div className="sm:col-span-2">
                <button type="submit" className="inline-flex h-9 items-center rounded-control bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-brand-hover">
                  {t("settings.save")}
                </button>
              </div>
            </form>
          </Panel>
        </>
      )}
    </div>
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-0.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="text-sm">{value}</span>
    </div>
  );
}
