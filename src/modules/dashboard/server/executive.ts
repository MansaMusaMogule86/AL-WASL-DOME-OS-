import "server-only";
import { nextBookableRun } from "@/modules/dashboard/next-bookable";
import { type LayoutRole, layoutRoles } from "@/modules/facilities/layout-roles";
import { sql } from "drizzle-orm";
import { asCurrentUser, can, type StaffActor } from "@/lib/auth/actor";
import { addDays, businessDateOf, businessDayRange, parseBusinessDate, type BusinessDate } from "@/lib/dates";
import { listAcademySummaries, type AcademySummary } from "@/modules/academies/server/queries";
import { affiliateSummary, type AffiliateSummary } from "@/modules/affiliates/server/queries";
import { getAvailability, listBookings, listResources, type BookingDto } from "@/modules/bookings/server/service";

export type DashboardRange = "7d" | "30d" | "90d";

export type LiveResourceState =
  | "available"
  | "booked"
  | "training"
  | "game"
  | "event"
  | "maintenance"
  | "hold"
  | "closed"
  | "inactive";

export interface LiveResourceCardData {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  facilityCategory: string;
  units: string[];
  slotMinutes: number;
  capacityPlayers: number | null;
  isDemo: boolean;
  isPrimaryIndoor: boolean;
  /** Role in the dome derived from the unit mapping (pitch / fullDome / mini). */
  layoutRole: LayoutRole;
  /** For a mini pitch: the pitch it is a third of. */
  parentId: string | null;
  state: LiveResourceState;
  currentBooking: {
    id: string;
    reference: string;
    kind: string;
    status: string;
    start: string;
    end: string;
    remainingMinutes: number;
    contactName: string | null;
    holdExpiresAt: string | null;
    sourceResourceCode: string;
  } | null;
  nextAvailableSlot: {
    start: string;
    end: string;
    priceMinor: string | null;
    currency: string | null;
  } | null;
  nextScheduledBooking: {
    id: string;
    start: string;
    end: string;
    kind: string;
    contactName: string | null;
  } | null;
  /** Today's bookings on this resource or on any resource sharing its physical units (Full Dome ↔ pitches). */
  timeline: { start: string; end: string; kind: string; status: string; viaCode: string }[];
  /** Today's open minutes and booked minutes (union of the timeline, never double-counted). */
  todayOpenMinutes: number;
  todayBookedMinutes: number;
}

export interface AvailabilitySlotDto {
  start: string;
  end: string;
  status: "available" | "booked" | "closed" | "past" | "unavailable";
  price: { amountMinor: string; currency: string } | null;
}

export interface CalendarResourceDto {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
  facilityCategory: string;
  units: string[];
  slotMinutes: number;
  minDurationMinutes: number;
  maxDurationMinutes: number;
  capacityPlayers: number | null;
  status: string;
  isDemo: boolean;
}

export interface CalendarSnapshot {
  date: BusinessDate;
  view: "day" | "week";
  generatedAt: string;
  resources: CalendarResourceDto[];
  availabilityByResource: Record<string, AvailabilitySlotDto[]>;
  bookings: BookingDto[];
}

export interface TrendPoint {
  date: string;
  amountMinor: number;
  bookings: number;
}

export interface ExecutiveDashboardData {
  /** Affiliate programme summary (D-058); null when the viewer may not see affiliates. */
  affiliates: AffiliateSummary | null;
  today: BusinessDate;
  range: DashboardRange;
  generatedAt: string;
  isDemo: boolean;
  kpis: {
    bookedValue: {
      currency: string;
      amountMinor: number;
      previousAmountMinor: number;
      growthPct: number | null;
    };
    totalBookings: {
      count: number;
      previousCount: number;
      growthPct: number | null;
    };
    activeCustomers: {
      count: number;
      previousCount: number;
      growthPct: number | null;
    };
    pitchOccupancy: {
      percent: number;
      bookedUnitMinutes: number;
      scheduledUnitMinutes: number;
    } | null;
    gamesAndEvents: {
      count: number;
      previousCount: number;
    };
    openHolds: number;
  };
  liveResources: LiveResourceCardData[];
  calendar: CalendarSnapshot;
  trend: {
    currency: string;
    points: TrendPoint[];
    totalMinor: number;
    previousTotalMinor: number;
    growthPct: number | null;
  };
  upcomingGamesAndEvents: BookingDto[];
  academies: AcademySummary[];
  channels: { channel: string; count: number }[];
}

const ACTIVE_BOOKING = sql`(b.status in ('confirmed','checked_in','completed')
                           or (b.status in ('held','pending_payment') and b.hold_expires_at > now()))`;

const RANGE_DAYS: Record<DashboardRange, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

function growthPct(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

export function parseRange(raw: string | undefined): DashboardRange {
  if (raw === "7d" || raw === "30d" || raw === "90d") return raw;
  return "30d";
}

export function safeBusinessDate(raw: string | undefined, fallback: BusinessDate): BusinessDate {
  if (!raw) return fallback;
  try {
    return parseBusinessDate(raw);
  } catch {
    return fallback;
  }
}

export async function getCalendarSnapshot(
  actor: StaffActor,
  date: BusinessDate,
  view: "day" | "week" = "day",
): Promise<CalendarSnapshot> {
  const resourcesRaw = await listResources(actor);
  const resources: CalendarResourceDto[] = resourcesRaw.map((r) => ({
    id: r.id,
    code: r.code,
    nameEn: r.nameEn,
    nameAr: r.nameAr,
    facilityCategory: r.facility.category,
    units: r.units,
    slotMinutes: r.slotMinutes,
    minDurationMinutes: r.minDurationMinutes,
    maxDurationMinutes: r.maxDurationMinutes,
    capacityPlayers: r.capacityPlayers,
    status: r.status,
    isDemo: r.isDemo,
  }));

  const endDate = view === "week" ? addDays(date, 6) : date;
  const activeResources = resources.filter((r) => r.status === "active");
  const [availabilityPairs, bookings] = await Promise.all([
    Promise.all(
      activeResources.map(async (r) => [
        r.id,
        await getAvailability(actor, { resourceId: r.id, date, channel: "reception" }),
      ] as const),
    ),
    listBookings(actor, { from: date, to: endDate }),
  ]);

  const availabilityByResource: Record<string, AvailabilitySlotDto[]> = {};
  for (const [id, slots] of availabilityPairs) {
    availabilityByResource[id] = slots;
  }

  return {
    date,
    view,
    generatedAt: new Date().toISOString(),
    resources,
    availabilityByResource,
    bookings,
  };
}

function classifyLiveState(kind: string, status: string): LiveResourceState {
  if (kind === "maintenance") return "maintenance";
  if (status === "held" || status === "pending_payment") return "hold";
  if (kind === "academy") return "training";
  if (kind === "game" || kind === "tournament") return "game";
  if (kind === "event") return "event";
  return "booked";
}

function isPrimaryIndoorResource(r: CalendarResourceDto): boolean {
  if (r.units.length !== 1) return false;
  const cat = r.facilityCategory.toLowerCase();
  const name = r.nameEn.toLowerCase();
  return (cat.includes("indoor") || cat.includes("football") || cat.includes("pitch")) && !name.includes("outdoor") && !name.includes("party");
}

/** Previous business day's still-open tail (slots ending after now, its bookings) + today's snapshot. */
function mergeLateNight(prev: CalendarSnapshot, today: CalendarSnapshot, nowMs: number): CalendarSnapshot {
  const availabilityByResource: Record<string, AvailabilitySlotDto[]> = {};
  for (const r of today.resources) {
    const tail = (prev.availabilityByResource[r.id] ?? []).filter((s) => Date.parse(s.end) > nowMs);
    availabilityByResource[r.id] = [...tail, ...(today.availabilityByResource[r.id] ?? [])];
  }
  const seen = new Set(today.bookings.map((b) => b.id));
  return { ...today, availabilityByResource, bookings: [...prev.bookings.filter((b) => !seen.has(b.id) && Date.parse(b.end) > nowMs), ...today.bookings] };
}

type Row = Record<string, unknown>;

export async function getExecutiveDashboardData(
  actor: StaffActor,
  options: { date?: string; range?: string; view?: "day" | "week" } = {},
  now = new Date(),
): Promise<ExecutiveDashboardData> {
  const today = businessDateOf(now);
  const selectedDate = safeBusinessDate(options.date, today);
  const range = parseRange(options.range);
  const view = options.view === "week" ? "week" : "day";
  const days = RANGE_DAYS[range];

  const currentStartDate = addDays(today, -(days - 1));
  const previousStartDate = addDays(currentStartDate, -days);
  const previousEndDate = addDays(currentStartDate, -1);

  const curRangeStart = businessDayRange(currentStartDate).start.toISOString();
  const curRangeEnd = businessDayRange(today).end.toISOString();
  const prevRangeStart = businessDayRange(previousStartDate).start.toISOString();
  const prevRangeEnd = businessDayRange(previousEndDate).end.toISOString();
  // Games & events look FORWARD (what is coming up), over the same number of days as the selected range.
  const nowIso = now.toISOString();
  const upcomingEnd = businessDayRange(addDays(today, days - 1)).end.toISOString();
  const todayRange = businessDayRange(today);
  const todayStartIso = todayRange.start.toISOString();
  const todayEndIso = todayRange.end.toISOString();

  const org = actor.organization.organizationId;

  // Between midnight and early morning the venue may still be open on the previous business day (e.g. until 02:00):
  // the live pitch cards then also read that day's remaining slots and bookings.
  const dubaiHour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Asia/Dubai" }).format(now));
  const yesterday = addDays(today, -1);
  const [calendar, todayCalendar, academies, dbStats, lateNight] = await Promise.all([
    getCalendarSnapshot(actor, selectedDate, view),
    selectedDate === today ? Promise.resolve(null) : getCalendarSnapshot(actor, today, "day"),
    can(actor, "academies.read") ? listAcademySummaries(actor, 30) : Promise.resolve([]),
    asCurrentUser(actor.claims, async (tx) => {
      const exec = async (q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as Row[];

      const [kpiRow] = await exec(sql`
        select
          coalesce(sum(b.price_total_minor) filter (
            where b.status in ('confirmed','checked_in','completed')
              and lower(b.period) >= ${curRangeStart}::timestamptz
              and lower(b.period) <  ${curRangeEnd}::timestamptz
          ), 0)::bigint::text as cur_value,
          coalesce(sum(b.price_total_minor) filter (
            where b.status in ('confirmed','checked_in','completed')
              and lower(b.period) >= ${prevRangeStart}::timestamptz
              and lower(b.period) <  ${prevRangeEnd}::timestamptz
          ), 0)::bigint::text as prev_value,
          count(*) filter (
            where ${ACTIVE_BOOKING}
              and lower(b.period) >= ${curRangeStart}::timestamptz
              and lower(b.period) <  ${curRangeEnd}::timestamptz
          )::int as cur_bookings,
          count(*) filter (
            where ${ACTIVE_BOOKING}
              and lower(b.period) >= ${prevRangeStart}::timestamptz
              and lower(b.period) <  ${prevRangeEnd}::timestamptz
          )::int as prev_bookings,
          count(distinct coalesce(nullif(btrim(b.contact_phone), ''), lower(nullif(btrim(b.contact_name), '')))) filter (
            where ${ACTIVE_BOOKING}
              and lower(b.period) >= ${curRangeStart}::timestamptz
              and lower(b.period) <  ${curRangeEnd}::timestamptz
          )::int as cur_customers,
          count(distinct coalesce(nullif(btrim(b.contact_phone), ''), lower(nullif(btrim(b.contact_name), '')))) filter (
            where ${ACTIVE_BOOKING}
              and lower(b.period) >= ${prevRangeStart}::timestamptz
              and lower(b.period) <  ${prevRangeEnd}::timestamptz
          )::int as prev_customers,
          count(*) filter (
            where ${ACTIVE_BOOKING}
              and b.kind in ('game', 'event', 'tournament')
              and upper(b.period) >  ${nowIso}::timestamptz
              and lower(b.period) <  ${upcomingEnd}::timestamptz
          )::int as cur_games_events,
          count(*) filter (
            where ${ACTIVE_BOOKING}
              and b.kind in ('game', 'event', 'tournament')
              and lower(b.period) >= ${curRangeStart}::timestamptz
              and lower(b.period) <  ${nowIso}::timestamptz
          )::int as prev_games_events,
          count(*) filter (
            where b.status in ('held','pending_payment') and b.hold_expires_at > now()
          )::int as open_holds
        from app.bookings b
        where b.organization_id = ${org}::uuid and b.kind <> 'maintenance'`);

      // Physical-unit-deduplicated booked minutes today (never double-counts Full Dome + Pitch 1/2/3).
      const [unitBookedRow] = await exec(sql`
        select coalesce(sum(
          extract(epoch from upper(a.period * tstzrange(${todayStartIso}::timestamptz, ${todayEndIso}::timestamptz, '[)'))
                           - lower(a.period * tstzrange(${todayStartIso}::timestamptz, ${todayEndIso}::timestamptz, '[)'))) / 60
        ), 0)::int as booked_unit_minutes
        from app.booking_resource_allocations a
        join app.bookings b on b.id = a.booking_id
        where a.organization_id = ${org}::uuid
          and a.active
          and b.kind <> 'maintenance'
          and ${ACTIVE_BOOKING}
          and a.period && tstzrange(${todayStartIso}::timestamptz, ${todayEndIso}::timestamptz, '[)')`);

      // Daily booked value trend across the selected range in Asia/Dubai business dates.
      const trendRows = await exec(sql`
        with days as (
          select generate_series(${currentStartDate}::date, ${today}::date, interval '1 day')::date as d
        ),
        daily as (
          select (lower(b.period) at time zone 'Asia/Dubai')::date as d,
                 coalesce(sum(b.price_total_minor) filter (where b.status in ('confirmed','checked_in','completed')), 0)::bigint as amount_minor,
                 count(*) filter (where ${ACTIVE_BOOKING})::int as bookings
            from app.bookings b
           where b.organization_id = ${org}::uuid
             and b.kind <> 'maintenance'
             and lower(b.period) >= ${curRangeStart}::timestamptz
             and lower(b.period) <  ${curRangeEnd}::timestamptz
           group by 1
        )
        select to_char(days.d, 'YYYY-MM-DD') as day_str,
               coalesce(daily.amount_minor, 0)::text as amount_minor,
               coalesce(daily.bookings, 0)::int as bookings
          from days left join daily on daily.d = days.d
         order by days.d`);

      const channels = await exec(sql`
        select b.channel, count(*)::int as n
          from app.bookings b
         where b.organization_id = ${org}::uuid and b.kind <> 'maintenance' and ${ACTIVE_BOOKING}
           and lower(b.period) >= ${curRangeStart}::timestamptz
           and lower(b.period) <  ${curRangeEnd}::timestamptz
         group by b.channel order by n desc, b.channel`);

      return { kpiRow: kpiRow ?? {}, unitBookedRow: unitBookedRow ?? {}, trendRows, channels };
    }),
    dubaiHour < 6 ? getCalendarSnapshot(actor, yesterday, "day") : Promise.resolve(null),
  ]);

  const liveSnapshot = todayCalendar ?? calendar;
  const nowMs = now.getTime();
  const live = lateNight ? mergeLateNight(lateNight, liveSnapshot, nowMs) : liveSnapshot;

  // Deduplicated scheduled minutes per physical unit today.
  const scheduledMinutesByUnit = new Map<string, number>();
  for (const res of liveSnapshot.resources) {
    if (res.status !== "active") continue;
    const slots = liveSnapshot.availabilityByResource[res.id] ?? [];
    const openMinutes = slots
      .filter((s) => s.status !== "unavailable")
      .reduce((acc, s) => acc + (Date.parse(s.end) - Date.parse(s.start)) / 60_000, 0);
    for (const u of res.units) {
      const prev = scheduledMinutesByUnit.get(u) ?? 0;
      if (openMinutes > prev) scheduledMinutesByUnit.set(u, openMinutes);
    }
  }
  const scheduledUnitMinutes = [...scheduledMinutesByUnit.values()].reduce((a, b) => a + b, 0);
  const bookedUnitMinutes = Math.min(Number(dbStats.unitBookedRow.booked_unit_minutes ?? 0), scheduledUnitMinutes);

  // Build resource-to-unit lookup to propagate shared physical resource lockouts (e.g. Full Dome -> Pitch 1/2/3).
  const unitsByResourceId = new Map(live.resources.map((r) => [r.id, new Set(r.units)]));
  const activeBookingsToday = live.bookings.filter((b) => {
    if (b.status === "confirmed" || b.status === "checked_in" || b.status === "completed") return true;
    if ((b.status === "held" || b.status === "pending_payment") && b.holdExpiresAt) {
      return Date.parse(b.holdExpiresAt) > nowMs;
    }
    return false;
  });

  const roles = layoutRoles(live.resources);
  const liveResources: LiveResourceCardData[] = live.resources.map((r) => {
    const myUnits = new Set(r.units);
    const overlappingBookings = activeBookingsToday.filter((b) => {
      if (b.resource.id === r.id) return true;
      const bUnits = unitsByResourceId.get(b.resource.id);
      if (!bUnits) return false;
      for (const u of myUnits) if (bUnits.has(u)) return true;
      return false;
    });

    const current = overlappingBookings.find((b) => Date.parse(b.start) <= nowMs && nowMs < Date.parse(b.end)) ?? null;
    const nextScheduled =
      overlappingBookings
        .filter((b) => Date.parse(b.start) > nowMs && b.kind !== "maintenance")
        .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0] ?? null;

    const slots = live.availabilityByResource[r.id] ?? [];
    const run = nextBookableRun(slots, r.minDurationMinutes, nowMs);
    const nextAvailable = run ? { ...run.first, start: run.start, end: run.end } : null;
    const openNow = slots.some((s) => Date.parse(s.start) <= nowMs && nowMs < Date.parse(s.end) && s.status !== "closed" && s.status !== "unavailable");

    let state: LiveResourceState;
    if (r.status !== "active") {
      state = "inactive";
    } else if (current) {
      state = classifyLiveState(current.kind, current.status);
    } else if (openNow) {
      state = "available";
    } else {
      state = "closed";
    }

    const timeline = overlappingBookings
      .map((b) => ({ start: b.start, end: b.end, kind: b.kind, status: b.status, viaCode: b.resource.code }))
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
      .slice(0, 40);
    let bookedMs = 0;
    let coveredUntil = 0;
    for (const seg of timeline) {
      const s0 = Math.max(Date.parse(seg.start), coveredUntil);
      const e0 = Date.parse(seg.end);
      if (e0 > s0) { bookedMs += e0 - s0; coveredUntil = e0; }
    }
    const todayOpenMinutes = Math.round(slots
      .filter((s) => s.status !== "unavailable" && s.status !== "closed")
      .reduce((acc, s) => acc + (Date.parse(s.end) - Date.parse(s.start)) / 60_000, 0));

    return {
      id: r.id,
      code: r.code,
      nameEn: r.nameEn,
      nameAr: r.nameAr,
      facilityCategory: r.facilityCategory,
      timeline,
      todayOpenMinutes,
      todayBookedMinutes: Math.min(Math.round(bookedMs / 60_000), todayOpenMinutes || Number.MAX_SAFE_INTEGER),
      units: r.units,
      slotMinutes: r.slotMinutes,
      capacityPlayers: r.capacityPlayers,
      isDemo: r.isDemo,
      isPrimaryIndoor: roles.get(r.id)?.role === "pitch" || (roles.get(r.id)?.role === "other" && isPrimaryIndoorResource(r)),
      layoutRole: roles.get(r.id)?.role ?? "other",
      parentId: roles.get(r.id)?.parentId ?? null,
      state,
      currentBooking: current
        ? {
            id: current.id,
            reference: current.reference,
            kind: current.kind,
            status: current.status,
            start: current.start,
            end: current.end,
            remainingMinutes: Math.max(1, Math.round((Date.parse(current.end) - nowMs) / 60_000)),
            contactName: current.contactName,
            holdExpiresAt: current.holdExpiresAt,
            sourceResourceCode: current.resource.code,
          }
        : null,
      nextAvailableSlot: nextAvailable
        ? {
            start: nextAvailable.start,
            end: nextAvailable.end,
            priceMinor: nextAvailable.price?.amountMinor ?? null,
            currency: nextAvailable.price?.currency ?? null,
          }
        : null,
      nextScheduledBooking: nextScheduled
        ? {
            id: nextScheduled.id,
            start: nextScheduled.start,
            end: nextScheduled.end,
            kind: nextScheduled.kind,
            contactName: nextScheduled.contactName,
          }
        : null,
    };
  });

  const curVal = Number(dbStats.kpiRow.cur_value ?? 0);
  const prevVal = Number(dbStats.kpiRow.prev_value ?? 0);
  const curBookings = Number(dbStats.kpiRow.cur_bookings ?? 0);
  const prevBookings = Number(dbStats.kpiRow.prev_bookings ?? 0);
  const curCustomers = Number(dbStats.kpiRow.cur_customers ?? 0);
  const prevCustomers = Number(dbStats.kpiRow.prev_customers ?? 0);

  const upcomingGamesAndEvents = liveSnapshot.bookings
    .filter((b) => (b.kind === "game" || b.kind === "event" || b.kind === "tournament") && Date.parse(b.end) > nowMs)
    .slice(0, 6);

  return {
    today,
    range,
    generatedAt: now.toISOString(),
    isDemo: actor.organization.isDemo,
    kpis: {
      bookedValue: {
        currency: "AED",
        amountMinor: curVal,
        previousAmountMinor: prevVal,
        growthPct: growthPct(curVal, prevVal),
      },
      totalBookings: {
        count: curBookings,
        previousCount: prevBookings,
        growthPct: growthPct(curBookings, prevBookings),
      },
      activeCustomers: {
        count: curCustomers,
        previousCount: prevCustomers,
        growthPct: growthPct(curCustomers, prevCustomers),
      },
      pitchOccupancy:
        scheduledUnitMinutes > 0
          ? {
              percent: Math.round((bookedUnitMinutes / scheduledUnitMinutes) * 100),
              bookedUnitMinutes,
              scheduledUnitMinutes,
            }
          : null,
      gamesAndEvents: {
        count: Number(dbStats.kpiRow.cur_games_events ?? 0),
        previousCount: Number(dbStats.kpiRow.prev_games_events ?? 0),
      },
      openHolds: Number(dbStats.kpiRow.open_holds ?? 0),
    },
    liveResources,
    affiliates: can(actor, "affiliates.read") ? await affiliateSummary(actor).catch(() => null) : null,
    calendar,
    trend: {
      currency: "AED",
      points: dbStats.trendRows.map((r) => ({
        date: String(r.day_str),
        amountMinor: Number(r.amount_minor ?? 0),
        bookings: Number(r.bookings ?? 0),
      })),
      totalMinor: curVal,
      previousTotalMinor: prevVal,
      growthPct: growthPct(curVal, prevVal),
    },
    upcomingGamesAndEvents,
    academies,
    channels: dbStats.channels.map((c) => ({ channel: String(c.channel), count: Number(c.n) })),
  };
}
