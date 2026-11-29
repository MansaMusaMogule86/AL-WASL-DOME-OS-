import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { BookingCalendar } from "@/components/calendar/booking-calendar";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { safeBusinessDate } from "@/modules/dashboard/server/executive";
import { getBookingCalendar } from "@/modules/bookings/server/calendar";

export async function generateMetadata() {
  return { title: (await getTranslations("calendar"))("title") };
}

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = new Set(["all", "confirmed", "held", "checked_in", "completed", "no_show"]);

/** Dedicated reception booking calendar (implementation module 01, D-046). */
export default async function CalendarPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "bookings.read");
  const sp = await searchParams;
  const today = businessDateOf(new Date());
  const date = safeBusinessDate(one(sp.date), today);
  const view = one(sp.view) === "week" ? "week" : "day";
  const resource = one(sp.resource);
  const resourceId = resource && UUID.test(resource) ? resource : undefined;
  const status = one(sp.status) ?? "all";

  const data = await getBookingCalendar(actor, { date, view, resourceId });

  return (
    <BookingCalendar
      locale={locale}
      data={data}
      today={today}
      resourceFilter={resourceId ?? "all"}
      statusFilter={STATUSES.has(status) ? status : "all"}
      permissions={{
        create: can(actor, "bookings.create"),
        modify: can(actor, "bookings.modify"),
        cancel: can(actor, "bookings.cancel"),
      }}
    />
  );
}
