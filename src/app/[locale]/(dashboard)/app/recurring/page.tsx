import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { BookingNotice, BookingStatus, btnDanger, one, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { RecurringPlanner, type Occurrence } from "@/components/bookings/recurring-planner";
import { EmptyState } from "@/components/shared/states";
import { Alert, Input, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { cancelSeriesAction } from "@/modules/bookings/server/actions";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { listRecurringSeries } from "@/modules/bookings/server/ops-series";
import { listResources, previewRecurring } from "@/modules/bookings/server/service";
import { errorKey } from "@/modules/bookings/errors";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.recurring") };
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = ["customer", "academy", "internal"] as const;

/** Recurring bookings (implementation module 05): weekly series with a preview before anything is written. */
export default async function RecurringPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "bookings.read");
  const t = await getTranslations("bookingOps");
  const tw = await getTranslations("academies.weekday");
  const sp = await searchParams;
  const canCreate = can(actor, "bookings.recurring");
  const name = (o: { nameEn: string; nameAr: string }) => (locale === "ar" ? o.nameAr : o.nameEn);

  const [resources, series] = await Promise.all([listResources(actor), listRecurringSeries(actor)]);
  const kind = (KINDS as readonly string[]).includes(one(sp.kind)) ? one(sp.kind) : "customer";
  const values = {
    resourceId: UUID_RE.test(one(sp.resource)) && resources.some((r) => r.id === one(sp.resource)) ? one(sp.resource) : "",
    weekday: /^[1-7]$/.test(one(sp.weekday)) ? one(sp.weekday) : "1",
    startTime: HHMM.test(one(sp.start)) ? one(sp.start) : "",
    duration: /^\d{2,3}$/.test(one(sp.duration)) ? one(sp.duration) : "60",
    from: DATE.test(one(sp.from)) ? one(sp.from) : "",
    to: DATE.test(one(sp.to)) ? one(sp.to) : "",
    interval: /^[1-4]$/.test(one(sp.interval)) ? one(sp.interval) : "1",
    kind,
    contact: one(sp.contact).slice(0, 120),
  };

  let occurrences: Occurrence[] | null = null;
  let previewError = "";
  if (canCreate && values.resourceId && values.startTime && values.from && values.to) {
    try {
      occurrences = await previewRecurring(actor, {
        resourceId: values.resourceId,
        weekday: Number(values.weekday),
        startTime: values.startTime,
        durationMinutes: Number(values.duration),
        from: values.from,
        to: values.to,
        intervalWeeks: Number(values.interval),
        kind: kind as (typeof KINDS)[number],
        skipConflicts: false,
      });
    } catch (e) {
      previewError = errorKey(e);
    }
  }

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={t("recurring.title")} subtitle={t("recurring.subtitle")} />
      <BookingNotice sp={sp} />
      {previewError ? <Alert tone="danger" role="alert">{t.has(`errors.${previewError}`) ? t(`errors.${previewError}`) : t("errors.generic")}</Alert> : null}
      {canCreate ? (
        <RecurringPlanner locale={locale} resources={resources} values={values} occurrences={occurrences} />
      ) : (
        <Alert tone="info">{t("recurring.noPermission")}</Alert>
      )}

      {series.length === 0 ? (
        <EmptyState title={t("recurring.empty")} description={t("recurring.emptyHint")} />
      ) : (
        <Panel className="overflow-x-auto" data-tour="recurring-table">
          <Table>
            <THead>
              <TR>
                <TH>{t("fields.facility")}</TH>
                <TH>{t("recurring.pattern")}</TH>
                <TH>{t("recurring.period")}</TH>
                <TH>{t("fields.source")}</TH>
                <TH>{t("fields.customer")}</TH>
                <TH>{t("fields.status")}</TH>
                <TH className="text-end">{t("recurring.upcoming")}</TH>
              </TR>
            </THead>
            <TBody>
              {series.map((s) => (
                <TR key={s.id}>
                  <TD className="whitespace-nowrap">{name(s.resource)}</TD>
                  <TD className="whitespace-nowrap tabular" dir="ltr">
                    {tw(String(s.weekday))} {s.startTime} · {s.durationMinutes}′{s.intervalWeeks > 1 ? ` · ×${s.intervalWeeks}w` : ""}
                  </TD>
                  <TD className="whitespace-nowrap tabular" dir="ltr">{s.validFrom} → {s.validTo}</TD>
                  <TD>{t(`kind.${s.kind}`)}</TD>
                  <TD className="max-w-48 truncate" title={s.contactName ?? undefined}>{s.contactName ?? "—"}</TD>
                  <TD><BookingStatus status={s.status} /></TD>
                  <TD className="text-end tabular">
                    {s.upcoming} / {s.total}
                    {canCreate && s.status === "active" && s.upcoming > 0 ? (
                      <form action={cancelSeriesAction} className="mt-1 flex items-center justify-end gap-2">
                        <input type="hidden" name="locale" value={locale} />
                        <input type="hidden" name="back" value="app/recurring" />
                        <input type="hidden" name="id" value={s.id} />
                        <Input name="reason" required minLength={3} maxLength={500} placeholder={t("recurring.cancelReason")} aria-label={t("recurring.cancelReason")} className="h-8 w-40" />
                        <button type="submit" className={`${btnDanger} h-8`}>{t("recurring.cancelSeries")}</button>
                      </form>
                    ) : null}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Panel>
      )}
      <p className="text-xs text-muted-foreground">{t("recurring.note")}</p>
    </div>
  );
}
