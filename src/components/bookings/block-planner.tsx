import { useTranslations } from "next-intl";
import Link from "next/link";
import { BookingStatus, When, btnOutline, btnPrimary } from "@/components/bookings/ops-ui";
import { Alert, Input, Panel, Select } from "@/components/ui/primitives";
import { createBlockAction } from "@/modules/bookings/server/actions";
import type { BookingDto } from "@/modules/bookings/server/service";

interface Props {
  locale: "en" | "ar";
  resources: { id: string; nameEn: string; nameAr: string }[];
  values: { resourceId: string; date: string; start: string; end: string; reason: string };
  previewing: boolean;
  conflicts: BookingDto[];
  idempotencyKey: string;
}

/** Block creation: a GET form previews the affected reservations; creation is refused while any remain (BR-10). */
export function BlockPlanner({ locale, resources, values: v, previewing, conflicts, idempotencyKey }: Props) {
  const t = useTranslations("bookingOps");
  const name = (o: { nameEn: string; nameAr: string }) => (locale === "ar" ? o.nameAr : o.nameEn);
  return (
    <Panel className="grid gap-3 p-4" data-tour="blocks-form">
      <h2 className="font-medium">{t("blocks.new")}</h2>
      <form method="get" className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs font-medium">{t("fields.facility")}
          <Select name="resource" defaultValue={v.resourceId} required className="w-48">
            <option value="" disabled>{t("filters.choose")}</option>
            {resources.map((r) => <option key={r.id} value={r.id}>{name(r)}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.date")}<Input type="date" name="date" defaultValue={v.date} required className="w-40" /></label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.startTime")}<Input type="time" name="start" defaultValue={v.start} required className="w-32" /></label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.endTime")}<Input type="time" name="end" defaultValue={v.end} required className="w-32" /></label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.reason")}<Input name="reason" defaultValue={v.reason} maxLength={500} className="w-64" /></label>
        <button type="submit" className={btnOutline}>{t("blocks.preview")}</button>
      </form>

      {previewing ? (
        <div className="grid gap-3">
          {conflicts.length > 0 ? (
            <Alert tone="warning">
              <strong className="block">{t("blocks.conflictsTitle", { count: conflicts.length })}</strong>
              {t("blocks.conflictsBody")}
              <ul className="mt-2 grid gap-1">
                {conflicts.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-2">
                    <Link className="font-mono text-xs underline" href={`/${locale}/app/reservations/${c.id}`}>{c.reference}</Link>
                    <When start={c.start} end={c.end} locale={locale} />
                    <BookingStatus status={c.status} />
                  </li>
                ))}
              </ul>
            </Alert>
          ) : (
            <Alert tone="success">{t("blocks.noConflicts")}</Alert>
          )}
          {v.reason.trim().length >= 3 ? (
            <form action={createBlockAction} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="back" value="app/blocks" />
              <input type="hidden" name="key" value={idempotencyKey} />
              <input type="hidden" name="resourceId" value={v.resourceId} />
              <input type="hidden" name="date" value={v.date} />
              <input type="hidden" name="startTime" value={v.start} />
              <input type="hidden" name="endTime" value={v.end} />
              <input type="hidden" name="reason" value={v.reason} />
              <button type="submit" disabled={conflicts.length > 0} className={`${btnPrimary} disabled:opacity-50`}>{t("blocks.create")}</button>
              {conflicts.length > 0 ? <span className="text-xs text-muted-foreground">{t("blocks.resolveFirst")}</span> : null}
            </form>
          ) : (
            <p className="text-xs text-muted-foreground">{t("blocks.needReason")}</p>
          )}
        </div>
      ) : null}
    </Panel>
  );
}
