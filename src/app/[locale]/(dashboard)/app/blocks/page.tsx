import { randomUUID } from "node:crypto";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { BlockPlanner } from "@/components/bookings/block-planner";
import { BookingNotice, BookingStatus, When, btnDanger, one, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { Input, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf, parseBusinessDate, zonedTimeToInstant } from "@/lib/dates";
import { releaseBlockAction } from "@/modules/bookings/server/actions";
import { blockConflicts, listBlocks } from "@/modules/bookings/server/ops";
import { listResources } from "@/modules/bookings/server/service";
import { safeBusinessDate } from "@/modules/dashboard/server/executive";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.blocks") };
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Maintenance blocks (implementation module 04): closures that use the same allocation path as bookings (D-014). */
export default async function BlocksPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "bookings.read");
  const t = await getTranslations("bookingOps");
  const sp = await searchParams;
  const canBlock = can(actor, "operations.blocks");
  const canRelease = can(actor, "bookings.cancel");
  const name = (o: { nameEn: string; nameAr: string }) => (locale === "ar" ? o.nameAr : o.nameEn);

  const [resources, blocks] = await Promise.all([listResources(actor), listBlocks(actor)]);
  const resourceId = UUID_RE.test(one(sp.resource)) && resources.some((r) => r.id === one(sp.resource)) ? one(sp.resource) : "";
  const date = safeBusinessDate(one(sp.date) || undefined, businessDateOf(new Date()));
  const start = HHMM.test(one(sp.start)) ? one(sp.start) : "";
  const end = HHMM.test(one(sp.end)) ? one(sp.end) : "";
  const reason = one(sp.reason).slice(0, 500);
  const previewing = canBlock && resourceId !== "" && start !== "" && end !== "" && end > start;
  const conflicts = previewing
    ? await blockConflicts(
        actor,
        resourceId,
        zonedTimeToInstant(parseBusinessDate(date), start).toISOString(),
        zonedTimeToInstant(parseBusinessDate(date), end).toISOString(),
      )
    : [];

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={t("blocks.title")} subtitle={t("blocks.subtitle")} />
      <BookingNotice sp={sp} />
      {canBlock ? (
        <BlockPlanner
          locale={locale}
          resources={resources}
          values={{ resourceId, date, start, end, reason }}
          previewing={previewing}
          conflicts={conflicts}
          idempotencyKey={`blk-${randomUUID()}`}
        />
      ) : null}

      {blocks.length === 0 ? (
        <EmptyState title={t("blocks.empty")} description={t("blocks.emptyHint")} />
      ) : (
        <Panel className="overflow-x-auto" data-tour="blocks-table">
          <Table>
            <THead>
              <TR>
                <TH>{t("fields.reference")}</TH>
                <TH>{t("fields.facility")}</TH>
                <TH>{t("fields.when")}</TH>
                <TH>{t("fields.reason")}</TH>
                <TH>{t("fields.status")}</TH>
                <TH className="text-end">{t("fields.actions")}</TH>
              </TR>
            </THead>
            <TBody>
              {blocks.map((b) => (
                <TR key={b.id}>
                  <TD className="font-mono text-xs">{b.reference}</TD>
                  <TD className="whitespace-nowrap">{name(b.resource)}</TD>
                  <TD><When start={b.start} end={b.end} locale={locale} /></TD>
                  <TD className="max-w-72 truncate" title={b.reason ?? undefined}>{b.reason ?? "—"}</TD>
                  <TD><BookingStatus status={b.status} /></TD>
                  <TD className="text-end">
                    {canRelease && b.status === "confirmed" ? (
                      <form action={releaseBlockAction} className="flex items-center justify-end gap-2">
                        <input type="hidden" name="locale" value={locale} />
                        <input type="hidden" name="back" value="app/blocks" />
                        <input type="hidden" name="id" value={b.id} />
                        <Input name="reason" required minLength={3} maxLength={500} placeholder={t("blocks.releaseReason")} className="h-8 w-44" aria-label={t("blocks.releaseReason")} />
                        <button type="submit" className={`${btnDanger} h-8`}>{t("blocks.release")}</button>
                      </form>
                    ) : null}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Panel>
      )}
      <p className="text-xs text-muted-foreground">{t("blocks.note")}</p>
    </div>
  );
}
