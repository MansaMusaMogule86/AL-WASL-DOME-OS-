import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { AcademyName, OpsNotice, OpsStatus, one, type Search } from "@/components/academies/ops-ui";
import { Weekdays } from "@/components/academies/academy-ui";
import { EmptyState } from "@/components/shared/states";
import { Input, PageHeader, Panel, Select } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { addDays, businessDateOf, formatDateTime, isoWeekday, type BusinessDate } from "@/lib/dates";
import { safeBusinessDate } from "@/modules/dashboard/server/executive";
import { cancelSessionAction, rescheduleSessionAction } from "@/modules/academies/server/operations-actions";
import { getAcademySettings, listAcademySessions, listAdvertisedSchedules } from "@/modules/academies/server/operations";
import { listAcademySummaries } from "@/modules/academies/server/queries";
import { listResources } from "@/modules/bookings/server/service";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.academySchedules") };
}

const UUID = /^[0-9a-f-]{36}$/i;

/** Confirmed academy training sessions (from contracts and camps), week by week, in Asia/Dubai. */
export default async function SchedulesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "academies.read");
  const t = await getTranslations("academyOps");
  const tn = await getTranslations("nav");
  const sp = await searchParams;
  const today = businessDateOf(new Date());
  const picked = safeBusinessDate(one(sp.week) || undefined, today);
  const weekStart = addDays(picked, 1 - isoWeekday(picked)); // Monday
  const weekEnd = addDays(weekStart, 6);
  const academyId = UUID.test(one(sp.academy)) ? one(sp.academy) : "";
  const resourceId = UUID.test(one(sp.facility)) ? one(sp.facility) : "";
  const [sessions, academies, resources, settings] = await Promise.all([
    listAcademySessions(actor, { from: weekStart, to: weekEnd, academyId: academyId || undefined, resourceId: resourceId || undefined }),
    listAcademySummaries(actor, 200),
    listResources(actor),
    getAcademySettings(actor),
  ]);
  const advertised = settings.showAdvertisedSchedules ? await listAdvertisedSchedules(actor) : [];
  const canCancel = can(actor, "bookings.cancel");
  const canMove = can(actor, "bookings.modify");
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const dayOf = (iso: string) => businessDateOf(new Date(iso));
  const time = (iso: string) => formatDateTime(new Date(iso), locale, undefined, { timeStyle: "short" });
  const dayLabel = (d: BusinessDate) => formatDateTime(new Date(`${d}T08:00:00Z`), locale, undefined, { weekday: "long", day: "numeric", month: "short" });
  const qs = (week: string) => `?week=${week}${academyId ? `&academy=${academyId}` : ""}${resourceId ? `&facility=${resourceId}` : ""}`;
  const back = `app/academies/schedules${qs(weekStart)}`;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={tn("items.academySchedules")} subtitle={t("schedules.subtitle")} />
      <OpsNotice sp={sp} />
      <form method="get" className="flex flex-wrap items-end gap-2">
        <Link href={`/${locale}/app/academies/schedules${qs(addDays(weekStart, -7))}`} className="inline-flex h-9 items-center rounded-control border px-3 text-sm hover:bg-muted" aria-label={t("schedules.prevWeek")}>‹</Link>
        <label className="grid gap-1 text-xs font-medium">{t("fields.week")}<Input name="week" type="date" dir="ltr" defaultValue={weekStart} className="w-40" /></label>
        <Link href={`/${locale}/app/academies/schedules${qs(addDays(weekStart, 7))}`} className="inline-flex h-9 items-center rounded-control border px-3 text-sm hover:bg-muted" aria-label={t("schedules.nextWeek")}>›</Link>
        <label className="grid gap-1 text-xs font-medium">{t("fields.academy")}
          <Select name="academy" defaultValue={academyId} className="w-52">
            <option value="">{t("filters.allAcademies")}</option>
            {academies.map((a) => <option key={a.id} value={a.id}>{a.nameEn}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.facility")}
          <Select name="facility" defaultValue={resourceId} className="w-44">
            <option value="">{t("filters.allFacilities")}</option>
            {resources.map((r) => <option key={r.id} value={r.id}>{r.nameEn.replace(/^DEMO\s+/i, "")}</option>)}
          </Select>
        </label>
        <button type="submit" className="h-9 rounded-control bg-primary px-4 text-sm text-primary-foreground">{t("filters.apply")}</button>
        <span className="ms-auto text-sm text-muted-foreground" dir="ltr">{weekStart} → {weekEnd}</span>
      </form>

      {sessions.length === 0 ? (
        <EmptyState title={t("schedules.empty")} description={t("schedules.emptyHint")} />
      ) : (
        <div className="grid gap-3" data-testid="schedule-week">
          {days.map((d) => {
            const list = sessions.filter((s) => dayOf(s.start) === d);
            if (list.length === 0) return null;
            return (
              <Panel key={d} className="p-4" aria-label={dayLabel(d)}>
                <h2 className={`mb-2 text-sm font-semibold ${d === today ? "text-brand" : ""}`}>{dayLabel(d)}</h2>
                <ul className="grid gap-2">
                  {list.map((s) => {
                    const live = ["confirmed", "held", "pending_payment"].includes(s.status) && Date.parse(s.start) > Date.now();
                    const minutes = Math.round((Date.parse(s.end) - Date.parse(s.start)) / 60_000);
                    return (
                      <li key={s.id} className="grid gap-2 rounded-control border bg-surface px-3 py-2 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-center">
                        <span className="whitespace-nowrap font-mono text-sm tabular-nums" dir="ltr">{time(s.start)}–{time(s.end)}</span>
                        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                          <AcademyName academy={s.academy} locale={locale} />
                          <span className="text-muted-foreground">{s.resourceName.replace(/^DEMO\s+/i, "")}</span>
                          <span className="text-xs text-muted-foreground" dir="ltr">{s.sourceLabel}</span>
                        </span>
                        <span className="flex flex-wrap items-center gap-2">
                          <OpsStatus status={s.status} />
                          {live && (canCancel || canMove) ? (
                            <details className="relative">
                              <summary className="cursor-pointer list-none rounded-control border px-2 py-1 text-xs hover:bg-muted">{t("actions.manage")}</summary>
                              <div className="absolute end-0 z-20 mt-1 grid w-72 gap-3 rounded-panel border bg-popover p-3 shadow-lg">
                                {canMove ? (
                                  <form action={rescheduleSessionAction} className="grid gap-2">
                                    <input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={s.id} /><input type="hidden" name="back" value={back} />
                                    <span className="text-xs font-semibold">{t("schedules.reschedule")}</span>
                                    <div className="flex gap-2">
                                      <Input name="date" type="date" required dir="ltr" defaultValue={dayOf(s.start)} aria-label={t("fields.date")} />
                                      <Input name="time" type="time" step={1800} required dir="ltr" defaultValue={formatDateTime(new Date(s.start), "en", undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })} aria-label={t("fields.time")} />
                                    </div>
                                    <input type="hidden" name="minutes" value={minutes} />
                                    <Input name="reason" required minLength={3} placeholder={t("fields.reason")} aria-label={t("fields.reason")} />
                                    <button type="submit" className="h-8 rounded-control bg-brand text-xs font-semibold text-brand-foreground">{t("actions.move")}</button>
                                  </form>
                                ) : null}
                                {canCancel ? (
                                  <form action={cancelSessionAction} className="grid gap-2 border-t pt-2">
                                    <input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={s.id} /><input type="hidden" name="back" value={back} />
                                    <Input name="reason" required minLength={3} placeholder={t("fields.reason")} aria-label={t("fields.reason")} />
                                    <button type="submit" className="h-8 rounded-control bg-danger text-xs font-semibold text-danger-foreground">{t("actions.cancelSession")}</button>
                                  </form>
                                ) : null}
                              </div>
                            </details>
                          ) : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </Panel>
            );
          })}
        </div>
      )}

      {settings.showAdvertisedSchedules && advertised.length > 0 ? (
        <Panel className="grid gap-3 p-4" aria-labelledby="adv-h">
          <div>
            <h2 id="adv-h" className="text-sm font-semibold">{t("schedules.advertised")}</h2>
            <p className="text-xs text-muted-foreground">{t("schedules.advertisedHint")}</p>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {advertised.map((a) => (
              <li key={a.academy.id} className="flex flex-wrap items-center gap-2 rounded-control border border-dashed px-3 py-2 text-sm">
                <AcademyName academy={a.academy} locale={locale} />
                <Weekdays days={a.weekdays} />
                {a.hours ? <span className="text-xs text-muted-foreground">{a.hours}</span> : null}
                {a.ageMin != null ? <span className="text-xs text-muted-foreground">{t("schedules.ages", { min: a.ageMin, max: a.ageMax ?? a.ageMin })}</span> : null}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}
