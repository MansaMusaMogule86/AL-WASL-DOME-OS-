/**
 * Booking calendar (implementation module 01, D-046): the engine facts the calendar renders.
 * Integrity itself (overlap, race, holds, transitions) is covered by booking-engine / booking-race;
 * these add the cases the calendar shows that were not yet asserted.
 */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import { at, book, bookingOrg, futureDate, overlapCount, type Venue } from "./booking-fixtures";
import { admin, expectSqlState, sqlAs } from "./helpers";

let V: Venue;
let recep: string;
let accountant: string;
const D = futureDate(40);

type Slot = { slot_start: string; slot_end: string; status: string };
const availability = (resource: string, date: string, user = recep) =>
  sqlAs<Slot>(user, "aal2", sql`select * from app.get_availability(${resource}::uuid, ${date}::date)`);
const statusAt = (slots: Slot[], instant: Date) =>
  slots.find((s) => new Date(s.slot_start).getTime() === instant.getTime())?.status;

beforeAll(async () => {
  V = await bookingOrg();
  recep = V.members.receptionist!.id;
  accountant = V.members.accountant!.id;
  // The party area runs on 60-minute slots (demo layout): 120–240 minutes, with a DEMO price.
  await admin`update app.facility_resources set slot_minutes = 60, min_duration_minutes = 120, max_duration_minutes = 240
               where id = ${V.resources.PARTY!}`;
  await admin`insert into app.pricing_rules (organization_id, resource_id, name, weekdays, start_time, end_time, price_per_slot_minor, is_demo)
              values (${V.orgId}, ${V.resources.PARTY!}, 'DEMO party', ${[1, 2, 3, 4, 5, 6, 7]}, '08:00', '00:00', 50000, true),
                     (${V.orgId}, ${V.resources.PARTY!}, 'DEMO party late', ${[1, 2, 3, 4, 5, 6, 7]}, '00:00', '02:00', 50000, true)`;
});

describe("full dome ↔ pitches, as the calendar shows them", () => {
  it("a full-dome booking shows every pitch as booked for its period (reverse direction)", async () => {
    const d = addDays(D, 1);
    await book(recep, { resource: V.resources["FULL-DOME"]!, start: at(d, "18:00"), end: at(d, "19:00") });
    for (const code of ["PITCH-1", "PITCH-2", "PITCH-3"]) {
      const slots = await availability(V.resources[code]!, d);
      expect(statusAt(slots, at(d, "18:00")), code).toBe("booked");
      expect(statusAt(slots, at(d, "18:30")), code).toBe("booked");
      expect(statusAt(slots, at(d, "19:00")), code).toBe("available");
    }
    expect(statusAt(await availability(V.resources["OUTDOOR-5"]!, d), at(d, "18:00"))).toBe("available");
    await expectSqlState(book(recep, { resource: V.resources["PITCH-2"]!, start: at(d, "18:30"), end: at(d, "19:30") }), "23P01");
  });

  it("simultaneous pitch + full-dome requests: exactly one wins, no overlap", async () => {
    const d = addDays(D, 2);
    const results = await Promise.allSettled([
      book(recep, { resource: V.resources["PITCH-1"]!, start: at(d, "20:00"), end: at(d, "21:00") }),
      book(recep, { resource: V.resources["FULL-DOME"]!, start: at(d, "20:00"), end: at(d, "21:00") }),
      book(recep, { resource: V.resources["PITCH-1"]!, start: at(d, "20:30"), end: at(d, "21:30") }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await overlapCount(V.orgId)).toBe(0);
  });
});

describe("holds", () => {
  it("an expired hold shows as available even before the cleanup job runs", async () => {
    const d = addDays(D, 3);
    const hold = await book(recep, { resource: V.resources["PITCH-3"]!, start: at(d, "18:00"), end: at(d, "19:00"), holdMinutes: 10 });
    expect(statusAt(await availability(V.resources["PITCH-3"]!, d), at(d, "18:00"))).toBe("booked");
    expect(statusAt(await availability(V.resources["FULL-DOME"]!, d), at(d, "18:00"))).toBe("booked");
    await admin`update app.bookings set hold_expires_at = now() - interval '1 second' where id = ${hold}`;
    expect(statusAt(await availability(V.resources["PITCH-3"]!, d), at(d, "18:00"))).toBe("available");
    expect(statusAt(await availability(V.resources["FULL-DOME"]!, d), at(d, "18:00"))).toBe("available");
  });
});

describe("30/60-minute resources", () => {
  it("the 60-minute party area offers hourly slots only", async () => {
    const slots = await availability(V.resources.PARTY!, addDays(D, 4));
    expect(slots).toHaveLength(18); // 08:00 → 02:00
    for (const s of slots) expect(new Date(s.slot_end).getTime() - new Date(s.slot_start).getTime()).toBe(3_600_000);
  });

  it.each([
    ["30-minute start on a 60-minute resource", "14:30", "16:30", "AW010"],
    ["below the 120-minute minimum", "14:00", "15:00", "AW014"],
    ["90 minutes is not a 60-minute multiple", "14:00", "15:30", "AW010"],
  ])("%s → %s", async (_n, s, e, code) => {
    const d = addDays(D, 5);
    await expectSqlState(book(recep, { resource: V.resources.PARTY!, start: at(d, s), end: at(d, e) }), code);
  });

  it("a valid 120-minute party booking is accepted", async () => {
    const d = addDays(D, 5);
    await book(recep, { resource: V.resources.PARTY!, start: at(d, "14:00"), end: at(d, "16:00") });
    expect(statusAt(await availability(V.resources.PARTY!, d), at(d, "15:00"))).toBe("booked");
  });

  it("30-minute pitches reject a 15-minute boundary and a 30-minute (below minimum) booking", async () => {
    const d = addDays(D, 6);
    await expectSqlState(book(recep, { resource: V.resources["PITCH-1"]!, start: at(d, "14:15"), end: at(d, "15:15") }), "AW010");
    await expectSqlState(book(recep, { resource: V.resources["PITCH-1"]!, start: at(d, "14:00"), end: at(d, "14:30") }), "AW014");
  });
});

describe("roles", () => {
  it("read-only roles see the calendar but cannot book from it", async () => {
    const d = addDays(D, 7);
    expect((await availability(V.resources["PITCH-1"]!, d, accountant)).length).toBeGreaterThan(0);
    await expectSqlState(book(accountant, { resource: V.resources["PITCH-1"]!, start: at(d, "14:00"), end: at(d, "15:00") }), "42501");
  });
});
