import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { OpsNotice, type Search } from "@/components/academies/ops-ui";
import { Alert, Field, Input, PageHeader, Panel, Select } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatDateTime } from "@/lib/dates";
import { ACADEMY_CATEGORIES } from "@/modules/academies/constants";
import { saveSettingsAction } from "@/modules/academies/server/operations-actions";
import { getAcademySettings } from "@/modules/academies/server/operations";
import { listResources } from "@/modules/bookings/server/service";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.academySettings") };
}

/** Academy configuration (D-048). Changes apply going forward; approved contracts are never rewritten. */
export default async function AcademySettingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "academies.read");
  const t = await getTranslations("academyOps");
  const ta = await getTranslations("academies");
  const tn = await getTranslations("nav");
  const [s, resources] = await Promise.all([getAcademySettings(actor), listResources(actor)]);
  const canManage = can(actor, "academies.manage");
  const isOwner = can(actor, "organization.ownership");

  return (
    <div className="grid w-full min-w-0 max-w-3xl grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={tn("items.academySettings")} subtitle={t("settings.subtitle")} />
      <OpsNotice sp={await searchParams} />
      <Alert tone="info">{t("settings.forwardOnly")}</Alert>
      <Panel className="p-5">
        <form action={saveSettingsAction} className="grid gap-5" data-testid="settings-form">
          <input type="hidden" name="locale" value={locale} />
          <fieldset disabled={!canManage} className="grid gap-4 sm:grid-cols-2">
            <Field label={t("settings.renewalReminderDays")} htmlFor="s-renew" hint={t("settings.renewalHint")}>
              <Input id="s-renew" name="renewalReminderDays" type="number" min={7} max={180} required dir="ltr" defaultValue={s.renewalReminderDays} />
            </Field>
            <Field label={t("settings.defaultSessionMinutes")} htmlFor="s-dur" hint={t("settings.durationHint")}>
              <Input id="s-dur" name="defaultSessionMinutes" type="number" min={30} max={240} step={30} required dir="ltr" defaultValue={s.defaultSessionMinutes} />
            </Field>
            <Field label={t("settings.defaultFacility")} htmlFor="s-res">
              <Select id="s-res" name="defaultResourceId" defaultValue={s.defaultResourceId ?? ""}>
                <option value="">{t("settings.noDefault")}</option>
                {resources.filter((r) => r.status === "active").map((r) => <option key={r.id} value={r.id}>{r.nameEn.replace(/^DEMO\s+/i, "")}</option>)}
              </Select>
            </Field>
            <div className="grid content-start gap-3 sm:col-span-2">
              <label className="inline-flex items-start gap-2 text-sm">
                <input type="checkbox" name="managersCanApprove" defaultChecked={s.managersCanApprove} disabled={!isOwner} className="mt-0.5 size-4" />
                <span>{t("settings.managersCanApprove")}<span className="block text-xs text-muted-foreground">{isOwner ? t("settings.approvalHint") : t("settings.ownerOnly")}</span></span>
              </label>
              {!isOwner && s.managersCanApprove ? <input type="hidden" name="managersCanApprove" value="on" /> : null}
              <label className="inline-flex items-start gap-2 text-sm">
                <input type="checkbox" name="showAdvertisedSchedules" defaultChecked={s.showAdvertisedSchedules} className="mt-0.5 size-4" />
                <span>{t("settings.showAdvertised")}<span className="block text-xs text-muted-foreground">{t("settings.advertisedHint")}</span></span>
              </label>
            </div>
          </fieldset>
          {canManage ? (
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className="h-10 rounded-control bg-brand px-5 text-sm font-semibold text-brand-foreground hover:bg-brand-hover">{t("settings.save")}</button>
              {s.updatedAt ? <span className="text-xs text-muted-foreground">{t("settings.lastSaved", { at: formatDateTime(new Date(s.updatedAt), locale) })}</span> : null}
            </div>
          ) : <p className="text-sm text-muted-foreground">{t("settings.readOnly")}</p>}
        </form>
      </Panel>
      <Panel className="grid gap-2 p-5">
        <h2 className="font-semibold">{t("settings.categories")}</h2>
        <p className="text-xs text-muted-foreground">{t("settings.categoriesHint")}</p>
        <ul className="flex flex-wrap gap-2">{ACADEMY_CATEGORIES.map((c) => <li key={c} className="rounded-control border px-2 py-1 text-xs">{ta(`category.${c}`)}</li>)}</ul>
      </Panel>
    </div>
  );
}
