import { useTranslations } from "next-intl";
import { btnOutline, btnPrimary } from "@/components/bookings/ops-ui";
import { Alert, Badge, Input, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/dates";
import { createRecurringAction } from "@/modules/bookings/server/actions";

export interface RecurringValues {
  resourceId: string;
  weekday: string;
  startTime: string;
  duration: string;
  from: string;
  to: string;
  interval: string;
  kind: string;
  contact: string;
}
export interface Occurrence {
  start: string;
  end: string;
  ok: boolean;
  problem: string | null;
}

interface Props {
  locale: "en" | "ar";
  resources: { id: string; nameEn: string; nameAr: string }[];
  values: RecurringValues;
  occurrences: Occurrence[] | null;
}

/** Preview-first recurring planner. The all-or-nothing default is explicit; skipping conflicts is an opt-in (BR-09). */
export function RecurringPlanner({ locale, resources, values: v, occurrences }: Props) {
  const t = useTranslations("bookingOps");
  const tw = useTranslations("academies.weekday");
  const name = (o: { nameEn: string; nameAr: string }) => (locale === "ar" ? o.nameAr : o.nameEn);
  const when = (iso: string) =>
    formatDateTime(new Date(iso), locale, undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  const bad = occurrences?.filter((o) => !o.ok).length ?? 0;
  return (
    <Panel className="grid gap-3 p-4" data-tour="recurring-form">
      <h2 className="font-medium">{t("recurring.new")}</h2>
      <form method="get" className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs font-medium">{t("fields.facility")}
          <Select name="resource" defaultValue={v.resourceId} required className="w-48">
            <option value="" disabled>{t("filters.choose")}</option>
            {resources.map((r) => <option key={r.id} value={r.id}>{name(r)}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-xs font-medium">{t("recurring.weekday")}
          <Select name="weekday" defaultValue={v.weekday || "1"} className="w-36">
            {[1, 2, 3, 4, 5, 6, 7].map((d) => <option key={d} value={d}>{tw(String(d))}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.startTime")}<Input type="time" name="start" defaultValue={v.startTime} required className="w-32" /></label>
        <label className="grid gap-1 text-xs font-medium">{t("recurring.duration")}<Input type="number" name="duration" min={15} max={600} step={15} defaultValue={v.duration || "60"} required className="w-28" /></label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.from")}<Input type="date" name="from" defaultValue={v.from} required className="w-40" /></label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.to")}<Input type="date" name="to" defaultValue={v.to} required className="w-40" /></label>
        <label className="grid gap-1 text-xs font-medium">{t("recurring.every")}
          <Select name="interval" defaultValue={v.interval || "1"} className="w-32">
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{t("recurring.weeks", { count: n })}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.source")}
          <Select name="kind" defaultValue={v.kind || "customer"} className="w-36">
            {["customer", "academy", "internal"].map((k) => <option key={k} value={k}>{t(`kind.${k}`)}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.customer")}<Input name="contact" defaultValue={v.contact} maxLength={120} className="w-48" /></label>
        <button type="submit" className={btnOutline}>{t("recurring.preview")}</button>
      </form>
      {occurrences ? (
        occurrences.length === 0 ? (
          <Alert tone="warning">{t("recurring.noOccurrences")}</Alert>
        ) : (
          <div className="grid gap-3">
            <Alert tone={bad > 0 ? "warning" : "success"}>{t("recurring.summary", { total: occurrences.length, bad })}</Alert>
            <div className="max-h-72 overflow-y-auto rounded-panel border">
              <Table>
                <THead><TR><TH>{t("fields.when")}</TH><TH>{t("fields.status")}</TH></TR></THead>
                <TBody>
                  {occurrences.map((o) => (
                    <TR key={o.start}>
                      <TD className="whitespace-nowrap tabular" dir="ltr">{when(o.start)}</TD>
                      <TD>
                        {o.ok ? (
                          <Badge dot tone="success">{t("recurring.free")}</Badge>
                        ) : (
                          <Badge dot tone="danger">{o.problem && t.has(`recurring.problems.${o.problem}`) ? t(`recurring.problems.${o.problem}`) : t("recurring.conflict")}</Badge>
                        )}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
            <form action={createRecurringAction} className="flex flex-wrap items-center gap-3">
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="back" value="app/recurring" />
              <input type="hidden" name="resourceId" value={v.resourceId} />
              <input type="hidden" name="weekday" value={v.weekday} />
              <input type="hidden" name="startTime" value={v.startTime} />
              <input type="hidden" name="durationMinutes" value={v.duration} />
              <input type="hidden" name="from" value={v.from} />
              <input type="hidden" name="to" value={v.to} />
              <input type="hidden" name="intervalWeeks" value={v.interval} />
              <input type="hidden" name="kind" value={v.kind} />
              <input type="hidden" name="contactName" value={v.contact} />
              {bad > 0 ? (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="skipConflicts" /> {t("recurring.skipConflicts")}
                </label>
              ) : null}
              <button type="submit" className={btnPrimary}>{t("recurring.create")}</button>
              <span className="text-xs text-muted-foreground">{bad > 0 ? t("recurring.partialNote") : t("recurring.atomicNote")}</span>
            </form>
          </div>
        )
      ) : null}
    </Panel>
  );
}
