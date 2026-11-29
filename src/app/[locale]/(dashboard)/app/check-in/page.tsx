import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { ArrivalsTable } from "@/components/bookings/arrivals-table";
import { BookingNotice, btnOutline, one, type Search } from "@/components/bookings/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { Input, PageHeader } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { addDays, businessDateOf } from "@/lib/dates";
import { splitArrivals } from "@/modules/bookings/bulk";
import { listDay, serverNowMs } from "@/modules/bookings/server/ops-series";
import { safeBusinessDate } from "@/modules/dashboard/server/executive";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.checkin") };
}

/**
 * Reception desk (implementation module 07). Attendance is separate from payment and confirmation: checking in only
 * changes the booking status through app.transition_booking; it never touches payments. The engine refuses check-in
 * earlier than 30 minutes before start and for cancelled bookings.
 */
export default async function CheckInPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "bookings.read");
  const t = await getTranslations("bookingOps");
  const sp = await searchParams;
  const today = businessDateOf(new Date());
  const date = safeBusinessDate(one(sp.date) || undefined, today);
  const q = one(sp.q).trim().toLowerCase().slice(0, 80);
  const canModify = can(actor, "bookings.modify");

  const all = await listDay(actor, date);
  const rows = q
    ? all.filter((b) => [b.reference, b.contactName ?? "", b.contactPhone ?? ""].some((v) => v.toLowerCase().includes(q)))
    : all;
  const { late, upcoming, arrived } = splitArrivals(rows, serverNowMs());
  const back = `app/check-in${date === today ? "" : `?date=${date}`}`;
  const shared = { locale, canModify, canReverse: can(actor, "bookings.override"), back } as const;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={t("checkin.title")} subtitle={t("checkin.subtitle")} />
      <BookingNotice sp={sp} />
      <form method="get" className="flex flex-wrap items-end gap-2" data-tour="checkin-search">
        <label className="grid gap-1 text-xs font-medium">{t("fields.search")}
          <Input name="q" defaultValue={q} placeholder={t("reservations.searchHint")} className="w-64" maxLength={80} />
        </label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.date")}<Input type="date" name="date" defaultValue={date} className="w-40" /></label>
        <button type="submit" className="h-9 rounded-control bg-primary px-4 text-sm text-primary-foreground">{t("filters.apply")}</button>
        <Link className={btnOutline} href={`?date=${addDays(date, -1)}`}>{t("checkin.prev")}</Link>
        <Link className={btnOutline} href="?">{t("checkin.today")}</Link>
        <Link className={btnOutline} href={`?date=${addDays(date, 1)}`}>{t("checkin.next")}</Link>
      </form>
      <p className="text-xs text-muted-foreground">{t("checkin.paymentNote")}</p>
      {all.length === 0 ? (
        <EmptyState title={t("checkin.empty")} description={t("checkin.emptyHint")} />
      ) : (
        <>
          <ArrivalsTable {...shared} title={t("checkin.late")} hint={t("checkin.lateHint")} list={late} kind="late" />
          <ArrivalsTable {...shared} title={t("checkin.upcoming")} list={upcoming} kind="arrive" />
          <ArrivalsTable {...shared} title={t("checkin.arrived")} list={arrived} kind="done" />
        </>
      )}
    </div>
  );
}
