/**
 * DEMO facility configuration for booking tests. Mirrors the REPORTED (not yet
 * confirmed — B-02) Al Wasl layout; prices are obviously fake test values.
 *   IN-1..IN-3  → PITCH-1..PITCH-3 (6-a-side) and FULL-DOME (all three)
 *   OUT-1       → OUTDOOR-5 (15-minute changeover buffer)
 *   PARTY-1     → PARTY (no pricing rule: exercises NO_PRICE)
 * Hours: every day 08:00 → 02:00 (next day), Asia/Dubai.
 * Pricing (fils): 08:00–17:00 = 10 000/slot; 17:00–24:00 and 00:00–02:00 = 15 000/slot (peak).
 */
import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { addDays, businessDateOf, parseBusinessDate, zonedTimeToInstant, type BusinessDate } from "@/lib/dates";
import { admin, orgWithRoles, sqlAs, type Aal } from "./helpers";

export type Venue = Awaited<ReturnType<typeof bookingOrg>>;

export async function bookingOrg(roles: string[] = ["manager", "receptionist", "accountant", "operations", "marketing"]) {
  const org = await orgWithRoles(roles, `bk-${randomBytes(2).toString("hex")}`);
  const [venue] = await admin`insert into app.venues (organization_id, name_en, name_ar, is_demo)
                               values (${org.orgId}, 'DEMO Venue', 'مرفق تجريبي', true) returning id`;
  const venueId = venue!.id as string;
  const [facility] = await admin`insert into app.facilities (organization_id, venue_id, sport_key, category, name_en, name_ar, is_demo)
                                  values (${org.orgId}, ${venueId}, 'football', 'football_pitches', 'DEMO Pitches', 'ملاعب تجريبية', true)
                                  returning id`;
  const facilityId = facility!.id as string;

  const units: Record<string, string> = {};
  for (const code of ["IN-1", "IN-2", "IN-3", "OUT-1", "PARTY-1"]) {
    const [u] = await admin`insert into app.physical_units (organization_id, venue_id, code, name_en, name_ar, is_demo)
                            values (${org.orgId}, ${venueId}, ${code}, ${`DEMO ${code}`}, ${code}, true) returning id`;
    units[code] = u!.id as string;
  }

  const resources: Record<string, string> = {};
  const defs: [string, string[], number][] = [
    ["PITCH-1", ["IN-1"], 0],
    ["PITCH-2", ["IN-2"], 0],
    ["PITCH-3", ["IN-3"], 0],
    ["FULL-DOME", ["IN-1", "IN-2", "IN-3"], 0],
    ["OUTDOOR-5", ["OUT-1"], 15],
    ["PARTY", ["PARTY-1"], 0],
  ];
  for (const [code, unitCodes, buffer] of defs) {
    const [r] = await admin`insert into app.facility_resources (organization_id, facility_id, code, name_en, name_ar,
                              slot_minutes, min_duration_minutes, max_duration_minutes, buffer_minutes, is_demo)
                            values (${org.orgId}, ${facilityId}, ${code}, ${`DEMO ${code}`}, ${code}, 30, 60, 180, ${buffer}, true)
                            returning id`;
    resources[code] = r!.id as string;
    for (const uc of unitCodes) {
      await admin`insert into app.facility_resource_mappings (organization_id, resource_id, physical_unit_id)
                  values (${org.orgId}, ${resources[code]!}, ${units[uc]!})`;
    }
  }

  for (let wd = 1; wd <= 7; wd++) {
    await admin`insert into app.operating_hours (organization_id, venue_id, weekday, opens_at, closes_at, closes_next_day)
                values (${org.orgId}, ${venueId}, ${wd}, '08:00', '02:00', true)`;
  }

  const all = [1, 2, 3, 4, 5, 6, 7];
  for (const code of ["PITCH-1", "PITCH-2", "PITCH-3", "FULL-DOME", "OUTDOOR-5"]) {
    const rid = resources[code]!;
    const price = code === "FULL-DOME" ? 3 : 1; // full dome = 3× a pitch
    await admin`insert into app.pricing_rules (organization_id, resource_id, name, weekdays, start_time, end_time, price_per_slot_minor, is_demo)
                values (${org.orgId}, ${rid}, 'DEMO off-peak', ${all}, '08:00', '17:00', ${10000 * price}, true),
                       (${org.orgId}, ${rid}, 'DEMO peak', ${all}, '17:00', '00:00', ${15000 * price}, true),
                       (${org.orgId}, ${rid}, 'DEMO late', ${all}, '00:00', '02:00', ${15000 * price}, true)`;
  }

  return { ...org, venueId, facilityId, units, resources };
}

/** A business date `days` ahead of today in Asia/Dubai (never in the past). */
export function futureDate(days: number): BusinessDate {
  return addDays(businessDateOf(new Date()), days);
}

export function at(date: BusinessDate | string, hhmm: string): Date {
  return zonedTimeToInstant(parseBusinessDate(date), hhmm);
}

export interface BookArgs {
  resource: string;
  start: Date;
  end: Date;
  kind?: string;
  channel?: string;
  holdMinutes?: number | null;
  idempotencyKey?: string | null;
  reason?: string | null;
}

export async function book(userId: string, a: BookArgs, aal: Aal = "aal2"): Promise<string> {
  const [row] = await sqlAs<{ id: string }>(
    userId,
    aal,
    sql`select app.create_booking(${a.resource}::uuid, ${a.start.toISOString()}::timestamptz, ${a.end.toISOString()}::timestamptz,
          ${a.kind ?? "customer"}, ${a.channel ?? "reception"}, ${a.holdMinutes ?? null}::int, ${a.idempotencyKey ?? null},
          ${"DEMO Customer"}, ${"+971500000000"}, ${null}, ${a.reason ?? null}) as id`,
  );
  return row!.id;
}

export async function statusOf(bookingId: string): Promise<string> {
  const [r] = await admin`select status from app.bookings where id = ${bookingId}`;
  return r!.status as string;
}

export async function overlapCount(orgId: string): Promise<number> {
  const [r] = await admin`
    select count(*)::int as n from app.booking_resource_allocations a
      join app.booking_resource_allocations b
        on a.physical_unit_id = b.physical_unit_id and a.booking_id < b.booking_id
       and a.active and b.active and a.period && b.period
     where a.organization_id = ${orgId}`;
  return r!.n as number;
}
