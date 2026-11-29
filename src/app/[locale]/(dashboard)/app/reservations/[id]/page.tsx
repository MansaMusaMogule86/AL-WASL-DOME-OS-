import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Amount, BookingKind, BookingNotice, BookingStatus, When, btnDanger, btnOutline, btnPrimary, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { Input, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatDateTime } from "@/lib/dates";
import { moveReservationAction, transitionReservationAction } from "@/modules/bookings/server/actions";
import { getReservationDetail } from "@/modules/bookings/server/ops";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.reservations") };
}

/** Which status buttons to offer. The SQL function remains the authority on legality and permission. */
const NEXT: Record<string, string[]> = {
  held: ["confirmed", "cancelled"],
  pending_payment: ["confirmed", "cancelled"],
  confirmed: ["checked_in", "completed", "no_show", "cancelled"],
  checked_in: ["completed"],
};

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="text-sm">{children}</span>
    </div>
  );
}

export default async function ReservationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "bookings.read");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const t = await getTranslations("bookingOps");
  const sp = await searchParams;
  const d = await getReservationDetail(actor, id);
  if (!d) notFound();
  const b = d.booking;
  const name = (o: { nameEn: string; nameAr: string }) => (locale === "ar" ? o.nameAr : o.nameEn);
  const back = `app/reservations/${b.id}`;
  const canModify = can(actor, "bookings.modify");
  const actions = (NEXT[b.status] ?? []).filter((to) =>
    to === "cancelled" ? can(actor, "bookings.cancel") : to === "confirmed" ? can(actor, "bookings.create") : canModify,
  );
  const movable = canModify && ["held", "pending_payment", "confirmed"].includes(b.status);
  const at = (iso: string) => formatDateTime(new Date(iso), locale);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title={<span className="font-mono">{b.reference}</span>}
        subtitle={<BookingStatus status={b.status} />}
        actions={<Link className={btnOutline} href={`/${locale}/app/reservations`}>{t("reservations.backToList")}</Link>}
      />
      <BookingNotice sp={sp} />

      <Panel className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <Info label={t("fields.when")}><When start={b.start} end={b.end} locale={locale} /></Info>
        <Info label={t("fields.facility")}>{name(b.resource)}</Info>
        <Info label={t("fields.source")}><BookingKind kind={b.kind} /> · {t(`channel.${b.channel}`)}</Info>
        <Info label={t("fields.customer")}>{b.contactName ?? "—"}</Info>
        <Info label={t("fields.phone")}><span dir="ltr">{b.contactPhone ?? "—"}</span></Info>
        <Info label={t("fields.amount")}><Amount minor={b.price.amountMinor} currency={b.price.currency} locale={locale} /></Info>
        {d.notes ? <Info label={t("fields.notes")}>{d.notes}</Info> : null}
        {d.cancellationReason ? <Info label={t("fields.cancellationReason")}>{d.cancellationReason}</Info> : null}
        {b.holdExpiresAt ? <Info label={t("fields.holdExpires")}>{at(b.holdExpiresAt)}</Info> : null}
        {b.movedFromBookingId ? (
          <Info label={t("fields.movedFrom")}>
            <Link className="underline" href={`/${locale}/app/reservations/${b.movedFromBookingId}`}>{t("reservations.viewOriginal")}</Link>
          </Info>
        ) : null}
        <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-3">{t("reservations.paymentNote")}</p>
      </Panel>

      {actions.length > 0 ? (
        <Panel className="grid gap-3 p-4" data-tour="reservation-actions">
          <h2 className="font-medium">{t("reservations.actions")}</h2>
          <form action={transitionReservationAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="id" value={b.id} />
            <input type="hidden" name="back" value={back} />
            <label className="grid gap-1 text-xs font-medium">{t("fields.reason")}
              <Input name="reason" maxLength={500} className="w-72" placeholder={t("fields.reasonHint")} />
            </label>
            {actions.map((to) => (
              <button key={to} type="submit" name="to" value={to} className={to === "cancelled" ? btnDanger : btnPrimary}>
                {t(`action.${to}`)}
              </button>
            ))}
          </form>
        </Panel>
      ) : null}
      {movable ? (
        <Panel className="grid gap-3 p-4">
          <h2 className="font-medium">{t("reservations.reschedule")}</h2>
          <p className="text-xs text-muted-foreground">{t("reservations.rescheduleNote")}</p>
          <form action={moveReservationAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="id" value={b.id} />
            <input type="hidden" name="back" value={back} />
            <label className="grid gap-1 text-xs font-medium">{t("fields.date")}<Input type="date" name="date" required className="w-40" /></label>
            <label className="grid gap-1 text-xs font-medium">{t("fields.startTime")}<Input type="time" name="startTime" required className="w-32" /></label>
            <label className="grid gap-1 text-xs font-medium">{t("fields.endTime")}<Input type="time" name="endTime" required className="w-32" /></label>
            <label className="grid gap-1 text-xs font-medium">{t("fields.reason")}<Input name="reason" required minLength={3} maxLength={500} className="w-64" /></label>
            <button type="submit" className={btnPrimary}>{t("action.move")}</button>
          </form>
        </Panel>
      ) : null}

      <Panel className="overflow-x-auto">
        <h2 className="border-b px-4 py-3 font-medium">{t("reservations.pricing")}</h2>
        <Table>
          <THead><TR><TH>{t("fields.item")}</TH><TH className="text-end">{t("fields.amount")}</TH></TR></THead>
          <TBody>
            {d.items.length === 0 ? (
              <TR><TD colSpan={2} className="text-muted-foreground">{t("reservations.noItems")}</TD></TR>
            ) : (
              d.items.map((i, n) => (
                <TR key={n}><TD>{i.description}</TD><TD className="text-end"><Amount minor={i.totalMinor} currency={i.currency} locale={locale} /></TD></TR>
              ))
            )}
          </TBody>
        </Table>
      </Panel>

      <Panel className="overflow-x-auto">
        <h2 className="border-b px-4 py-3 font-medium">{t("reservations.timeline")}</h2>
        <Table>
          <THead><TR><TH>{t("fields.when")}</TH><TH>{t("fields.from")}</TH><TH>{t("fields.to")}</TH><TH>{t("fields.reason")}</TH></TR></THead>
          <TBody>
            {d.history.map((h, n) => (
              <TR key={n}>
                <TD className="whitespace-nowrap tabular" dir="ltr">{at(h.at)}</TD>
                <TD>{h.from ? <BookingStatus status={h.from} /> : "—"}</TD>
                <TD><BookingStatus status={h.to} /></TD>
                <TD className="max-w-80 truncate" title={h.reason ?? undefined}>{h.reason ?? "—"}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Panel>
    </div>
  );
}
