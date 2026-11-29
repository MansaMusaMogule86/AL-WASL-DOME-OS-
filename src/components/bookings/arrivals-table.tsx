import { useTranslations } from "next-intl";
import Link from "next/link";
import { Amount, BookingStatus, When, btnOutline, btnPrimary } from "@/components/bookings/ops-ui";
import { Input, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { reverseCheckInAction, transitionReservationAction } from "@/modules/bookings/server/actions";
import type { BookingDto } from "@/modules/bookings/server/service";

interface Props {
  title: string;
  hint?: string;
  list: BookingDto[];
  kind: "arrive" | "late" | "done";
  locale: "en" | "ar";
  canModify: boolean;
  canReverse: boolean;
  back: string;
}

/** One reception list. Check-in / no-show go through app.transition_booking; payments are never touched. */
export function ArrivalsTable({ title, hint, list, kind, locale, canModify, canReverse, back }: Props) {
  const t = useTranslations("bookingOps");
  const name = (o: { nameEn: string; nameAr: string }) => (locale === "ar" ? o.nameAr : o.nameEn);
  return (
    <Panel className="overflow-x-auto" aria-label={title}>
      <h2 className="border-b px-4 py-3 font-medium">
        {title} <span className="text-xs text-muted-foreground tabular">({list.length})</span>
      </h2>
      {hint ? <p className="px-4 pt-2 text-xs text-muted-foreground">{hint}</p> : null}
      {list.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted-foreground">{t("checkin.none")}</p>
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>{t("fields.when")}</TH>
              <TH>{t("fields.facility")}</TH>
              <TH>{t("fields.customer")}</TH>
              <TH>{t("fields.reference")}</TH>
              <TH>{t("fields.status")}</TH>
              <TH className="text-end">{t("fields.amount")}</TH>
              <TH className="text-end">{t("fields.actions")}</TH>
            </TR>
          </THead>
          <TBody>
            {list.map((b) => (
              <TR key={b.id}>
                <TD><When start={b.start} end={b.end} locale={locale} /></TD>
                <TD className="whitespace-nowrap">{name(b.resource)}</TD>
                <TD className="max-w-48 truncate" title={b.contactName ?? undefined}>
                  {b.contactName ?? "—"}{" "}
                  {b.contactPhone ? <span dir="ltr" className="text-xs text-muted-foreground">{b.contactPhone}</span> : null}
                </TD>
                <TD className="font-mono text-xs">
                  <Link className="hover:underline" href={`/${locale}/app/reservations/${b.id}`}>{b.reference}</Link>
                </TD>
                <TD><BookingStatus status={b.status} /></TD>
                <TD className="text-end"><Amount minor={b.price.amountMinor} currency={b.price.currency} locale={locale} /></TD>
                <TD className="text-end">
                  {canReverse && kind === "done" && b.status === "checked_in" ? (
                    <form action={reverseCheckInAction} className="flex items-center justify-end gap-2">
                      <input type="hidden" name="locale" value={locale} />
                      <input type="hidden" name="id" value={b.id} />
                      <input type="hidden" name="back" value={back} />
                      <Input name="reason" required minLength={3} maxLength={500} placeholder={t("checkin.reverseReason")} aria-label={t("checkin.reverseReason")} className="h-8 w-44" />
                      <button type="submit" className={`${btnOutline} h-8`}>{t("checkin.reverse")}</button>
                    </form>
                  ) : null}
                  {canModify && kind !== "done" ? (
                    <form action={transitionReservationAction} className="flex justify-end gap-2">
                      <input type="hidden" name="locale" value={locale} />
                      <input type="hidden" name="id" value={b.id} />
                      <input type="hidden" name="back" value={back} />
                      <button type="submit" name="to" value="checked_in" className={`${btnPrimary} h-8`}>{t("action.checked_in")}</button>
                      {kind === "late" ? (
                        <button type="submit" name="to" value="no_show" className={`${btnOutline} h-8`}>{t("action.no_show")}</button>
                      ) : null}
                    </form>
                  ) : null}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Panel>
  );
}
