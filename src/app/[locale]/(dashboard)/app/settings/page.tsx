import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { Alert, Field, Input, PageHeader, Panel, Select } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { saveOnlineResourcesAction, savePortalSettingsAction, saveSettingsAction } from "@/modules/administration/server/actions";
import { getOrgSettings, getPortalSettings, listResourcesForPortal } from "@/modules/administration/server/queries";
import { can } from "@/lib/auth/actor";
import { serverEnv } from "@/config/env.server";
import { siteUrl } from "@/lib/site";
import { stripeConfig } from "@/modules/payments/stripe";
import { saveDeliverySettingsAction } from "@/modules/messaging/server/actions";
import { deliveryState } from "@/modules/messaging/server/send";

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
  const manageFacilities = can(actor, "facilities.manage");
  const [s, portal, resources] = await Promise.all([getOrgSettings(actor), getPortalSettings(actor), manageFacilities ? listResourcesForPortal(actor) : Promise.resolve([])]);
  const tp = await getTranslations("portalAdmin");
  const stripe = stripeConfig(serverEnv());
  const delivery = await deliveryState(actor);
  const td = await getTranslations("delivery");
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
          <Panel className="grid gap-3 p-4" data-testid="portal-settings">
            <div className="grid gap-0.5">
              <h2 className="font-semibold">{tp("title")}</h2>
              <p className="text-xs text-muted-foreground">{tp("subtitle", { resources: portal.onlineResources, accounts: portal.accounts })}</p>
            </div>
            <form action={savePortalSettingsAction} className="grid max-w-2xl gap-4 sm:grid-cols-2">
              <input type="hidden" name="locale" value={locale} />
              <label className="flex items-center gap-2 text-sm font-medium sm:col-span-2">
                <input type="checkbox" name="enabled" defaultChecked={portal.enabled} className="size-4" /> {tp("enabled")}
              </label>
              <Field label={tp("bookingDays")} htmlFor="bookingDays"><Input id="bookingDays" name="bookingDays" type="number" min={1} max={90} defaultValue={portal.bookingDays} required /></Field>
              <Field label={tp("maxActive")} htmlFor="maxActive"><Input id="maxActive" name="maxActive" type="number" min={1} max={20} defaultValue={portal.maxActive} required /></Field>
              <Field label={tp("cancelHours")} htmlFor="cancelHours"><Input id="cancelHours" name="cancelHours" type="number" min={0} max={168} defaultValue={portal.cancelHours} required /></Field>
              <Field label={tp("paymentMode")} htmlFor="onlinePayment">
                <Select id="onlinePayment" name="onlinePayment" defaultValue={portal.onlinePayment}>
                  {(["off", "optional", "required"] as const).map((m) => <option key={m} value={m}>{tp(`modes.${m}`)}</option>)}
                </Select>
              </Field>
              <p className="text-xs text-muted-foreground [overflow-wrap:anywhere] sm:col-span-2" data-testid="stripe-status">
                {stripe ? tp("stripeReady", { mode: tp(stripe.live ? "live" : "test") }) : tp("stripeMissing")}{" "}
                {tp("webhookHint", { url: `${siteUrl().origin}/api/v1/payments/stripe/webhook` })}
              </p>
              <Field label={tp("welcomeEn")} htmlFor="welcomeEn"><Input id="welcomeEn" name="welcomeEn" maxLength={500} defaultValue={portal.welcomeEn} /></Field>
              <Field label={tp("welcomeAr")} htmlFor="welcomeAr"><Input id="welcomeAr" name="welcomeAr" maxLength={500} defaultValue={portal.welcomeAr} dir="rtl" /></Field>
              <p className="text-xs text-muted-foreground sm:col-span-2">{tp("help")}</p>
              <div className="sm:col-span-2">
                <button type="submit" className="inline-flex h-9 items-center rounded-control bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-brand-hover">{tp("save")}</button>
              </div>
            </form>
            {manageFacilities ? (
              <form action={saveOnlineResourcesAction} className="grid gap-2 border-t pt-3">
                <input type="hidden" name="locale" value={locale} />
                <span className="text-sm font-medium">{tp("onlinePitches")}</span>
                <div className="flex flex-wrap gap-2">
                  {resources.map((r) => (
                    <label key={r.id} className="flex items-center gap-2 rounded-control border px-3 py-1.5 text-sm">
                      <input type="checkbox" name="online" value={r.id} defaultChecked={r.online} disabled={!r.active} className="size-4" />
                      <span dir="auto">{locale === "ar" ? r.nameAr : r.nameEn}</span>
                    </label>
                  ))}
                </div>
                <div><button type="submit" className="inline-flex h-9 items-center rounded-control border px-4 text-sm font-medium hover:bg-muted">{tp("saveOnline")}</button></div>
              </form>
            ) : null}
          </Panel>
          <Panel className="grid gap-3 p-4" data-testid="delivery-settings">
            <div className="grid gap-0.5">
              <h2 className="font-semibold">{td("title")}</h2>
              <p className="text-xs text-muted-foreground">{td("subtitle")}</p>
              <p className="text-xs" data-testid="delivery-status">
                {td("emailStatus", { state: td(delivery.emailReady ? "ready" : "missing") })} · {td("whatsappStatus", { state: td(delivery.whatsappReady ? "ready" : "missing") })}
              </p>
            </div>
            <form action={saveDeliverySettingsAction} className="grid max-w-2xl gap-3 sm:grid-cols-2">
              <input type="hidden" name="locale" value={locale} />
              <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="email" defaultChecked={delivery.emailEnabled} className="size-4" /> {td("email")}</label>
              <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="whatsapp" defaultChecked={delivery.whatsappEnabled} className="size-4" /> {td("whatsapp")}</label>
              <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="confirmations" defaultChecked={delivery.bookingConfirmations} className="size-4" /> {td("confirmations")}</label>
              <Field label={td("template")} htmlFor="template" hint={td("templateHint")}><Input id="template" name="template" defaultValue={delivery.whatsappTemplate} pattern="[a-z0-9_]*" dir="ltr" /></Field>
              <Field label={td("templateLang")} htmlFor="templateLang"><Input id="templateLang" name="templateLang" defaultValue={delivery.whatsappTemplateLang} pattern="[a-z]{2}(_[A-Z]{2})?" dir="ltr" /></Field>
              <p className="text-xs text-muted-foreground sm:col-span-2">{td("windowNote")}</p>
              <div className="sm:col-span-2">
                <button type="submit" className="inline-flex h-9 items-center rounded-control bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-brand-hover">{td("save")}</button>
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
