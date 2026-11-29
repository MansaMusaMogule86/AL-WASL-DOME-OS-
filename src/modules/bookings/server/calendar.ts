import "server-only";
import type { StaffActor } from "@/lib/auth/actor";
import { addDays, type BusinessDate } from "@/lib/dates";
import { getAvailability, listBookings, listResources, type BookingDto } from "./service";

export type CalendarResourceRow = Awaited<ReturnType<typeof listResources>>[number];
export type CalendarSlotRow = Awaited<ReturnType<typeof getAvailability>>[number];

export interface CalendarData {
  date: BusinessDate;
  view: "day" | "week";
  /** Every resource of the organization (for filters and shared-unit detection). */
  resources: CalendarResourceRow[];
  /** Columns: day view = one per active resource (or the filtered one); week view = 7 days of `resourceId`. */
  columns: { key: string; date: BusinessDate; resourceId: string; slots: CalendarSlotRow[] }[];
  bookings: BookingDto[];
  generatedAt: string;
}

/**
 * Calendar read model. Reads only through the canonical booking service (RLS as the current user);
 * no second availability engine.
 */
export async function getBookingCalendar(
  actor: StaffActor,
  q: { date: BusinessDate; view: "day" | "week"; resourceId?: string },
): Promise<CalendarData> {
  const listed = await listResources(actor);
  // Facility order from the data, then single-unit resources before combined ones (Pitch 1–3, then Full Dome).
  const facilityRank = new Map<string, number>();
  for (const r of listed) if (!facilityRank.has(r.facility.id)) facilityRank.set(r.facility.id, facilityRank.size);
  const resources = [...listed].sort(
    (a, b) => facilityRank.get(a.facility.id)! - facilityRank.get(b.facility.id)! || a.units.length - b.units.length,
  );
  const active = resources.filter((r) => r.status === "active");
  const selected = active.find((r) => r.id === q.resourceId);

  const pairs: { date: BusinessDate; resourceId: string }[] =
    q.view === "week"
      ? selected || active[0]
        ? Array.from({ length: 7 }, (_, i) => ({ date: addDays(q.date, i), resourceId: (selected ?? active[0])!.id }))
        : []
      : (selected ? [selected] : active).map((r) => ({ date: q.date, resourceId: r.id }));

  const endDate = q.view === "week" ? addDays(q.date, 6) : q.date;
  const [columns, bookings] = await Promise.all([
    Promise.all(
      pairs.map(async (p) => ({
        key: `${p.date}:${p.resourceId}`,
        ...p,
        slots: await getAvailability(actor, { resourceId: p.resourceId, date: p.date, channel: "reception" }),
      })),
    ),
    // Overnight slots (until 02:00) belong to the business date but fall on the next calendar day.
    listBookings(actor, { from: q.date, to: addDays(endDate, 1) }),
  ]);

  return { date: q.date, view: q.view, resources, columns, bookings, generatedAt: new Date().toISOString() };
}
