import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { AcademyName, OpsNotice, OpsStatus, one, type Search } from "@/components/academies/ops-ui";
import { Weekdays } from "@/components/academies/academy-ui";
import { EmptyState } from "@/components/shared/states";
import { Alert, Field, Input, PageHeader, Panel, Select } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { cancelCampAction, saveCampAction, scheduleCampAction } from "@/modules/academies/server/operations-actions";
import { getAcademySettings, listCamps } from "@/modules/academies/server/operations";
import { listAcademySummaries } from "@/modules/academies/server/queries";
import { listResources } from "@/modules/bookings/server/service";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.academyCamps") };
}

/** Camps: scheduling and capacity only (D-048). No registration, no charging, no public publishing. */
export default async function CampsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "academies.read");
  const t = await getTranslations("academyOps");
  const tn = await getTranslations("nav");
  const tw = await getTranslations("academies.weekday");
  const sp = await searchParams;
  const canManage = can(actor, "academies.manage");
  const canSchedule = canManage && can(actor, "bookings.recurring");
  const [camps, academies, resources, settings] = await Promise.all([
    listCamps(actor),
    canManage ? listAcademySummaries(actor, 200) : Promise.resolve([]),
    canManage ? listResources(actor) : Promise.resolve([]),
    getAcademySettings(actor),
  ]);
  const today = businessDateOf(new Date());

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={tn("items.academyCamps")} subtitle={t("camps.subtitle")} />
      <OpsNotice sp={sp} />
      <Alert tone="info">{t("camps.noRegistration")}</Alert>

      {canManage ? (
        <details className="rounded-panel border bg-surface-raised" open={one(sp.new) === "1"}>
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">{t("camps.new")}</summary>
          <form action={saveCampAction} className="grid gap-4 border-t p-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="camp-form">
            <input type="hidden" name="locale" value={locale} />
            <Field label={t("fields.academy")} htmlFor="c-academy">
              <Select id="c-academy" name="academyId" required defaultValue="">
                <option value="" disabled>{t("fields.chooseAcademy")}</option>
                {academies.map((a) => <option key={a.id} value={a.id}>{a.nameEn}</option>)}
              </Select>
            </Field>
            <Field label={t("fields.campName")} htmlFor="c-name"><Input id="c-name" name="name" required minLength={2} maxLength={160} /></Field>
            <Field label={t("fields.facility")} htmlFor="c-res">
              <Select id="c-res" name="resourceId" required defaultValue={settings.defaultResourceId ?? ""}>
                <option value="" disabled>{t("fields.chooseFacility")}</option>
                {resources.filter((r) => r.status === "active").map((r) => <option key={r.id} value={r.id}>{r.nameEn.replace(/^DEMO\s+/i, "")}</option>)}
              </Select>
            </Field>
            <Field label={t("fields.startsOn")} htmlFor="c-start"><Input id="c-start" name="startsOn" type="date" required dir="ltr" min={today} /></Field>
            <Field label={t("fields.endsOn")} htmlFor="c-end"><Input id="c-end" name="endsOn" type="date" required dir="ltr" min={today} /></Field>
            <Field label={t("fields.time")} htmlFor="c-time"><Input id="c-time" name="startTime" type="time" step={1800} required dir="ltr" defaultValue="09:00" /></Field>
            <Field label={t("fields.durationMinutes")} htmlFor="c-dur"><Input id="c-dur" name="durationMinutes" type="number" min={30} max={600} step={30} required dir="ltr" defaultValue={settings.defaultSessionMinutes} /></Field>
            <Field label={t("fields.capacity")} htmlFor="c-cap"><Input id="c-cap" name="capacity" type="number" min={1} max={1000} dir="ltr" /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label={t("fields.ageMin")} htmlFor="c-amin"><Input id="c-amin" name="ageMin" type="number" min={2} max={99} dir="ltr" /></Field>
              <Field label={t("fields.ageMax")} htmlFor="c-amax"><Input id="c-amax" name="ageMax" type="number" min={2} max={99} dir="ltr" /></Field>
            </div>
            <fieldset className="grid gap-1.5 sm:col-span-2 lg:col-span-3">
              <legend className="text-sm font-medium">{t("fields.weekdays")}</legend>
              <div className="flex flex-wrap gap-3">
                {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                  <label key={d} className="inline-flex items-center gap-1.5 text-sm"><input type="checkbox" name="weekdays" value={d} defaultChecked={d <= 5} className="size-4" />{tw(String(d))}</label>
                ))}
              </div>
            </fieldset>
            <Field label={t("fields.notes")} htmlFor="c-notes"><Input id="c-notes" name="notes" maxLength={2000} /></Field>
            <div className="sm:col-span-2 lg:col-span-3">
              <button type="submit" className="h-10 rounded-control bg-brand px-5 text-sm font-semibold text-brand-foreground hover:bg-brand-hover">{t("camps.saveDraft")}</button>
            </div>
          </form>
        </details>
      ) : null}

      {camps.length === 0 ? (
        <EmptyState title={t("camps.empty")} />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {camps.map((m) => (
            <Panel key={m.id} className="grid gap-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="grid gap-1">
                  <h2 className="font-semibold">{m.name}</h2>
                  <AcademyName academy={m.academy} locale={locale} />
                </div>
                <OpsStatus status={m.status} />
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted-foreground">{t("fields.period")}</dt><dd dir="ltr" className="text-start font-mono text-xs">{m.startsOn} → {m.endsOn}</dd>
                <dt className="text-muted-foreground">{t("fields.weekdays")}</dt><dd><Weekdays days={m.weekdays} /></dd>
                <dt className="text-muted-foreground">{t("fields.time")}</dt><dd><span dir="ltr" className="font-mono text-xs">{m.startTime}</span> · {t("units.minutes", { m: m.durationMinutes })} · {m.resourceName.replace(/^DEMO\s+/i, "")}</dd>
                <dt className="text-muted-foreground">{t("fields.capacity")}</dt><dd>{m.capacity ?? "—"}{m.ageMin != null ? ` · ${t("schedules.ages", { min: m.ageMin, max: m.ageMax ?? m.ageMin })}` : ""}</dd>
                <dt className="text-muted-foreground">{t("fields.sessions")}</dt><dd>{t("camps.sessionCounts", { sessions: m.sessions, upcoming: m.upcoming, cancelled: m.cancelled })}</dd>
                {m.statusReason ? <><dt className="text-muted-foreground">{t("fields.reason")}</dt><dd>{m.statusReason}</dd></> : null}
              </dl>
              {canManage && (m.status === "draft" || m.status === "scheduled") ? (
                <div className="flex flex-wrap items-end gap-2 border-t pt-3">
                  {m.status === "draft" && canSchedule ? (
                    <form action={scheduleCampAction} className="flex items-center gap-2">
                      <input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={m.id} />
                      <label className="inline-flex items-center gap-1.5 text-xs"><input type="checkbox" name="skipConflicts" className="size-4" />{t("contracts.skipConflicts")}</label>
                      <button type="submit" className="h-9 rounded-control bg-brand px-4 text-sm font-semibold text-brand-foreground">{t("camps.schedule")}</button>
                    </form>
                  ) : null}
                  <form action={cancelCampAction} className="flex items-center gap-2">
                    <input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={m.id} />
                    <Input name="reason" required minLength={3} placeholder={t("fields.reason")} aria-label={t("fields.reason")} className="w-44" />
                    <button type="submit" className="h-9 rounded-control border border-danger/50 px-3 text-sm text-danger hover:bg-danger/10">{t("camps.cancel")}</button>
                  </form>
                </div>
              ) : null}
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
