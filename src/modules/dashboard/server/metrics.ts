import "server-only";
import { sql } from "drizzle-orm";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";
import { businessDateOf, businessDayRange, businessMonthRange, type BusinessDate } from "@/lib/dates";
import { getAvailability } from "@/modules/bookings/server/service";

/**
 * Owner overview metrics (D-042). Every number comes from the booking engine tables, read as the
 * signed-in user under RLS. Definitions (also shown in the UI):
 * - "Active" booking: confirmed, checked_in, completed, or a held/pending_payment booking whose hold has not expired.
 *   Maintenance blocks are excluded from every booking metric.
 * - Booked value: Σ price_total_minor of confirmed/checked_in/completed bookings starting in the period. This is the
 *   agreed price, NOT collected payments or recognised revenue (Phase 04).
 * - Utilization today: booked non-maintenance minutes on each resource ÷ that resource's scheduled slot minutes,
 *   summed over active resources. Overlapping resources (e.g. a Full Dome) count their own bookings only.
 */
const ACTIVE = sql`(b.status in ('confirmed','checked_in','completed')
                   or (b.status in ('held','pending_payment') and b.hold_expires_at > now()))`;

type Row = Record<string, unknown>;

export interface OverviewMetrics {
  today: BusinessDate;
  todayBookings: number;
  monthBookings: number;
  bookedValue: { currency: string; amountMinor: bigint }[];
  openHolds: number;
  utilization: { bookedMinutes: number; scheduledMinutes: number } | null;
  channels: { channel: string; count: number }[];
  upcoming: {
    id: string; reference: string; kind: string; status: string; channel: string; start: string; end: string;
    resourceEn: string; resourceAr: string; contactName: string | null;
  }[];
  resources: {
    id: string; code: string; nameEn: string; nameAr: string; state: "inactive" | "closed" | "occupied" | "free";
    isDemo: boolean;
  }[];
}

export async function getOverviewMetrics(actor: StaffActor, now = new Date()): Promise<OverviewMetrics> {
  const org = actor.organization.organizationId;
  const today = businessDateOf(now);
  const day = businessDayRange(today);
  const month = businessMonthRange(today);
  const dayStart = day.start.toISOString();
  const dayEnd = day.end.toISOString();

  const { summary, channels, upcoming, resources, bookedByResource } = await asCurrentUser(actor.claims, async (tx) => {
    const exec = async (q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as Row[];
    const summary = await exec(sql`
      select
        count(*) filter (where b.period && tstzrange(${dayStart}::timestamptz, ${dayEnd}::timestamptz, '[)')) as today,
        count(*) filter (where lower(b.period) >= ${month.start.toISOString()}::timestamptz
                           and lower(b.period) <  ${month.end.toISOString()}::timestamptz) as month,
        count(*) filter (where b.status in ('held','pending_payment')) as holds
        from app.bookings b
       where b.organization_id = ${org}::uuid and b.kind <> 'maintenance' and ${ACTIVE}`);
    const value = await exec(sql`
      select b.currency, sum(b.price_total_minor)::text as total
        from app.bookings b
       where b.organization_id = ${org}::uuid and b.kind <> 'maintenance'
         and b.status in ('confirmed','checked_in','completed')
         and lower(b.period) >= ${month.start.toISOString()}::timestamptz
         and lower(b.period) <  ${month.end.toISOString()}::timestamptz
       group by b.currency order by b.currency`);
    const channels = await exec(sql`
      select b.channel, count(*)::int as n
        from app.bookings b
       where b.organization_id = ${org}::uuid and b.kind <> 'maintenance' and ${ACTIVE}
         and lower(b.period) >= ${month.start.toISOString()}::timestamptz
         and lower(b.period) <  ${month.end.toISOString()}::timestamptz
       group by b.channel order by n desc, b.channel`);
    const upcoming = await exec(sql`
      select b.id, b.reference, b.kind, b.status, b.channel, lower(b.period) as starts_at, upper(b.period) as ends_at,
             r.name_en, r.name_ar, b.contact_name
        from app.bookings b join app.facility_resources r on r.id = b.resource_id
       where b.organization_id = ${org}::uuid and ${ACTIVE} and lower(b.period) >= now()
       order by lower(b.period), r.code
       limit 8`);
    const resources = await exec(sql`
      select r.id, r.code, r.name_en, r.name_ar, r.is_demo,
             (r.status = 'active' and f.status = 'active') as active,
             exists (
               select 1 from app.booking_resource_allocations a join app.bookings b on b.id = a.booking_id
                where a.active and a.period @> now() and ${ACTIVE}
                  and a.physical_unit_id in (select m.physical_unit_id from app.facility_resource_mappings m
                                              where m.resource_id = r.id)
             ) as occupied
        from app.facility_resources r join app.facilities f on f.id = r.facility_id
       where r.organization_id = ${org}::uuid and f.archived_at is null
       order by f.display_order, r.code`);
    const bookedByResource = await exec(sql`
      select b.resource_id,
             sum(extract(epoch from upper(b.period * tstzrange(${dayStart}::timestamptz, ${dayEnd}::timestamptz, '[)'))
                                  - lower(b.period * tstzrange(${dayStart}::timestamptz, ${dayEnd}::timestamptz, '[)'))) / 60)::int as minutes
        from app.bookings b
       where b.organization_id = ${org}::uuid and b.kind <> 'maintenance' and ${ACTIVE}
         and b.period && tstzrange(${dayStart}::timestamptz, ${dayEnd}::timestamptz, '[)')
       group by b.resource_id`);
    return { summary: { ...(summary[0] ?? {}), value } as Row & { value: Row[] }, channels, upcoming, resources, bookedByResource };
  });

  // Schedule and "open now" come from the engine's own availability function (single authority).
  const activeResources = resources.filter((r) => Boolean(r.active));
  const slotsByResource = new Map(
    await Promise.all(
      activeResources.map(async (r) => [String(r.id), await getAvailability(actor, { resourceId: String(r.id), date: today, channel: "reception" })] as const),
    ),
  );
  const bookedMap = new Map(bookedByResource.map((r) => [String(r.resource_id), Number(r.minutes)]));
  let scheduledMinutes = 0;
  let bookedMinutes = 0;
  for (const [id, slots] of slotsByResource) {
    for (const s of slots) if (s.status !== "unavailable") scheduledMinutes += (Date.parse(s.end) - Date.parse(s.start)) / 60_000;
    bookedMinutes += bookedMap.get(id) ?? 0;
  }
  const t = now.getTime();

  return {
    today,
    todayBookings: Number(summary.today ?? 0),
    monthBookings: Number(summary.month ?? 0),
    openHolds: Number(summary.holds ?? 0),
    bookedValue: (summary.value as Row[]).map((v) => ({ currency: String(v.currency), amountMinor: BigInt(String(v.total)) })),
    utilization: scheduledMinutes > 0 ? { bookedMinutes: Math.min(bookedMinutes, scheduledMinutes), scheduledMinutes } : null,
    channels: channels.map((c) => ({ channel: String(c.channel), count: Number(c.n) })),
    upcoming: upcoming.map((u) => ({
      id: String(u.id),
      reference: String(u.reference),
      kind: String(u.kind),
      status: String(u.status),
      channel: String(u.channel),
      start: new Date(String(u.starts_at)).toISOString(),
      end: new Date(String(u.ends_at)).toISOString(),
      resourceEn: String(u.name_en),
      resourceAr: String(u.name_ar),
      contactName: (u.contact_name as string | null) ?? null,
    })),
    resources: resources.map((r) => {
      const slots = slotsByResource.get(String(r.id));
      const openNow = !!slots?.some((s) => Date.parse(s.start) <= t && t < Date.parse(s.end));
      const state = !r.active ? "inactive" : r.occupied ? "occupied" : openNow ? "free" : "closed";
      return { id: String(r.id), code: String(r.code), nameEn: String(r.name_en), nameAr: String(r.name_ar), state, isDemo: Boolean(r.is_demo) };
    }),
  };
}
