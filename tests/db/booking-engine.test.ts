/**
 * Phase 02 acceptance: booking engine rules (docs/BOOKING_ENGINE.md).
 * Includes the Phase 00 spike scenarios ported to the real schema.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { bookings } from "@/db/schema";
import { addDays } from "@/lib/dates";
import { at, book, bookingOrg, futureDate, overlapCount, statusOf, type Venue } from "./booking-fixtures";
import { admin, asUser, expectSqlState, sqlAs } from "./helpers";

let V: Venue;
let R: Venue["resources"];
let mgr: string;
let recep: string;
const D = futureDate(20);

beforeAll(async () => {
  V = await bookingOrg();
  R = V.resources;
  mgr = V.members.manager!.id;
  recep = V.members.receptionist!.id;
});

describe("overlap integrity (Phase 00 spike, ported)", () => {
  it("full dome conflicts with any pitch; pitches are independent; adjacent bookings are fine", async () => {
    const d = addDays(D, 1);
    const p1 = await book(recep, { resource: R["PITCH-1"]!, start: at(d, "18:00"), end: at(d, "19:00") });
    expect(await statusOf(p1)).toBe("confirmed");
    await expectSqlState(book(recep, { resource: R["FULL-DOME"]!, start: at(d, "18:30"), end: at(d, "19:30") }), "23P01");
    await book(recep, { resource: R["PITCH-2"]!, start: at(d, "18:00"), end: at(d, "19:00") });
    await book(recep, { resource: R["PITCH-1"]!, start: at(d, "19:00"), end: at(d, "20:00") });
    await book(recep, { resource: R["FULL-DOME"]!, start: at(d, "21:00"), end: at(d, "22:30") });
    await expectSqlState(book(recep, { resource: R["PITCH-3"]!, start: at(d, "22:00"), end: at(d, "23:00") }), "23P01");
    await book(recep, { resource: R["OUTDOOR-5"]!, start: at(d, "21:00"), end: at(d, "22:30") });
    expect(await overlapCount(V.orgId)).toBe(0);
  });

  it("a full-dome booking allocates all three indoor units", async () => {
    const d = addDays(D, 2);
    const id = await book(recep, { resource: R["FULL-DOME"]!, start: at(d, "10:00"), end: at(d, "11:00") });
    const rows = await admin`select physical_unit_id from app.booking_resource_allocations where booking_id = ${id} and active`;
    expect(rows.map((r) => r.physical_unit_id).sort()).toEqual([V.units["IN-1"], V.units["IN-2"], V.units["IN-3"]].sort());
  });

  it("changeover buffer extends the allocation", async () => {
    const d = addDays(D, 3);
    await book(recep, { resource: R["OUTDOOR-5"]!, start: at(d, "18:00"), end: at(d, "19:00") });
    await expectSqlState(book(recep, { resource: R["OUTDOOR-5"]!, start: at(d, "19:00"), end: at(d, "20:00") }), "23P01");
    await book(recep, { resource: R["OUTDOOR-5"]!, start: at(d, "19:30"), end: at(d, "20:30") });
  });
});

describe("validation rules", () => {
  const d = addDays(D, 4);
  it.each([
    ["misaligned start", "18:10", "19:10", "AW010"],
    ["too short (min 60)", "18:00", "18:30", "AW014"],
    ["too long (max 180)", "12:00", "15:30", "AW014"],
    ["before opening", "06:00", "07:00", "AW011"],
    ["after overnight close", "02:00", "03:00", "AW011"],
  ])("%s → %s", async (_n, s, e, code) => {
    const end = e < s ? at(addDays(d, 1), e) : at(d, e);
    const start = s === "02:00" ? at(addDays(d, 1), s) : at(d, s);
    await expectSqlState(book(recep, { resource: R["PITCH-1"]!, start, end: s === "02:00" ? at(addDays(d, 1), e) : end }), code);
  });

  it("end before start → AW014", async () => {
    await expectSqlState(book(recep, { resource: R["PITCH-1"]!, start: at(d, "19:00"), end: at(d, "18:00") }), "AW014");
  });

  it("customer bookings need a configured price; maintenance does not", async () => {
    await expectSqlState(book(recep, { resource: R["PARTY"]!, start: at(d, "10:00"), end: at(d, "11:00") }), "AW016");
    await book(V.members.operations!.id, {
      resource: R["PARTY"]!, start: at(d, "10:00"), end: at(d, "11:00"), kind: "maintenance", reason: "DEMO deep clean",
    });
  });

  it("past bookings: refused for reception; manager override needs a reason", async () => {
    const past = futureDate(-2);
    await expectSqlState(book(recep, { resource: R["PITCH-1"]!, start: at(past, "18:00"), end: at(past, "19:00") }), "AW013");
    await expectSqlState(book(mgr, { resource: R["PITCH-1"]!, start: at(past, "18:00"), end: at(past, "19:00") }), "AW024");
    const id = await book(mgr, {
      resource: R["PITCH-1"]!, start: at(past, "18:00"), end: at(past, "19:00"), reason: "DEMO back-office correction",
    });
    const [log] = await admin`select reason from app.audit_logs where entity_id = ${id} and action = 'bookings.insert'`;
    expect(log!.reason).toBe("DEMO back-office correction");
  });

  it("closures block customer bookings but not maintenance blocks", async () => {
    const c = addDays(D, 5);
    await asUser(mgr, "aal2", (tx) =>
      tx.execute(sql`insert into app.availability_rules (organization_id, venue_id, period, reason, created_by)
                     values (${V.orgId}::uuid, ${V.venueId}::uuid,
                             tstzrange(${at(c, "12:00").toISOString()}::timestamptz, ${at(c, "16:00").toISOString()}::timestamptz, '[)'),
                             'DEMO private event', ${mgr}::uuid)`),
    );
    await expectSqlState(book(recep, { resource: R["PITCH-2"]!, start: at(c, "13:00"), end: at(c, "14:00") }), "AW012");
    await book(mgr, { resource: R["PITCH-2"]!, start: at(c, "13:00"), end: at(c, "14:00"), kind: "maintenance", reason: "DEMO repair" });
  });
});

describe("pricing snapshot", () => {
  it("prices each slot by its own rule (off-peak → peak boundary)", async () => {
    const d = addDays(D, 6);
    const id = await book(recep, { resource: R["PITCH-1"]!, start: at(d, "16:30"), end: at(d, "17:30") });
    const [b] = await admin`select price_total_minor, currency from app.bookings where id = ${id}`;
    expect(b).toEqual({ price_total_minor: "25000", currency: "AED" });
    const items = await admin`select unit_price_minor from app.booking_items where booking_id = ${id} order by slot_start`;
    expect(items.map((i) => i.unit_price_minor)).toEqual(["10000", "15000"]);
  });

  it("quote matches the booking total", async () => {
    const d = addDays(D, 6);
    const [q] = await sqlAs<{ total_minor: string; priced_slots: number; unpriced_slots: number }>(
      recep, "aal2",
      sql`select * from app.quote_booking(${R["FULL-DOME"]!}::uuid, ${at(d, "20:00").toISOString()}::timestamptz,
                                          ${at(d, "21:30").toISOString()}::timestamptz)`,
    );
    expect(q).toMatchObject({ total_minor: "135000", priced_slots: 3, unpriced_slots: 0 });
  });

  it("later price changes do not alter existing bookings", async () => {
    const d = addDays(D, 7);
    const id = await book(recep, { resource: R["PITCH-3"]!, start: at(d, "10:00"), end: at(d, "11:00") });
    await admin`update app.pricing_rules set price_per_slot_minor = 99900 where resource_id = ${R["PITCH-3"]!} and name = 'DEMO off-peak'`;
    const [b] = await admin`select price_total_minor from app.bookings where id = ${id}`;
    expect(b!.price_total_minor).toBe("20000");
    await admin`update app.pricing_rules set price_per_slot_minor = 10000 where resource_id = ${R["PITCH-3"]!} and name = 'DEMO off-peak'`;
  });
});

describe("Asia/Dubai business-day boundaries", () => {
  it("a booking across local midnight is accepted inside overnight hours and priced per slot", async () => {
    const d = addDays(D, 8);
    const id = await book(recep, { resource: R["PITCH-1"]!, start: at(d, "23:30"), end: at(addDays(d, 1), "00:30") });
    const [b] = await admin`select reference, price_total_minor, lower(period) as s from app.bookings where id = ${id}`;
    expect(new Date(b!.s as string).toISOString()).toBe(at(d, "23:30").toISOString()); // 19:30Z
    expect(String(b!.reference)).toContain(`-${d.slice(2, 4)}${d.slice(5, 7)}${d.slice(8, 10)}-`); // local date
    expect(b!.price_total_minor).toBe("30000");
  });

  it("availability for a date includes its overnight slots and nothing of the next morning", async () => {
    const d = addDays(D, 9);
    await book(recep, { resource: R["PITCH-2"]!, start: at(d, "18:00"), end: at(d, "19:00") });
    const slots = await sqlAs<{ slot_start: string; status: string; price_minor: string }>(
      recep, "aal2", sql`select * from app.get_availability(${R["PITCH-2"]!}::uuid, ${d}::date)`,
    );
    expect(slots).toHaveLength(36); // 08:00 → 02:00 in 30-minute slots
    expect(new Date(slots[0]!.slot_start).toISOString()).toBe(at(d, "08:00").toISOString());
    expect(new Date(slots.at(-1)!.slot_start).toISOString()).toBe(at(addDays(d, 1), "01:30").toISOString());
    const s18 = slots.find((s) => new Date(s.slot_start).getTime() === at(d, "18:00").getTime())!;
    expect(s18.status).toBe("booked");
    expect(slots.filter((s) => s.status === "booked")).toHaveLength(2);
  });

  it("the full dome shows booked where any pitch is booked", async () => {
    const d = addDays(D, 9);
    const slots = await sqlAs<{ slot_start: string; status: string }>(
      recep, "aal2", sql`select * from app.get_availability(${R["FULL-DOME"]!}::uuid, ${d}::date)`,
    );
    expect(slots.filter((s) => s.status === "booked").map((s) => new Date(s.slot_start).toISOString())).toEqual([
      at(d, "18:00").toISOString(),
      at(d, "18:30").toISOString(),
    ]);
  });
});

describe("holds, idempotency and late payment", () => {
  it("duplicate requests with the same idempotency key return the same booking", async () => {
    const d = addDays(D, 10);
    const key = `idem-${randomUUID()}`;
    const a = await book(recep, { resource: R["PITCH-1"]!, start: at(d, "18:00"), end: at(d, "19:00"), idempotencyKey: key });
    const b = await book(recep, { resource: R["PITCH-1"]!, start: at(d, "18:00"), end: at(d, "19:00"), idempotencyKey: key });
    expect(b).toBe(a);
    await expectSqlState(
      book(recep, { resource: R["PITCH-1"]!, start: at(d, "20:00"), end: at(d, "21:00"), idempotencyKey: key }),
      "AW021",
    );
    const [n] = await admin`select count(*)::int as n from app.bookings where idempotency_key = ${key}`;
    expect(n!.n).toBe(1);
  });

  it("a live hold blocks; an expired hold is released lazily for the next booking", async () => {
    const d = addDays(D, 11);
    const hold = await book(recep, { resource: R["PITCH-3"]!, start: at(d, "18:00"), end: at(d, "19:00"), holdMinutes: 10 });
    expect(await statusOf(hold)).toBe("held");
    await expectSqlState(book(recep, { resource: R["FULL-DOME"]!, start: at(d, "18:00"), end: at(d, "19:00") }), "23P01");
    await admin`update app.bookings set hold_expires_at = now() - interval '1 second' where id = ${hold}`;
    await book(recep, { resource: R["FULL-DOME"]!, start: at(d, "18:00"), end: at(d, "19:00") });
    expect(await statusOf(hold)).toBe("expired");
    expect(await overlapCount(V.orgId)).toBe(0);
  });

  it("late payment: re-confirms if the slot is still free", async () => {
    const d = addDays(D, 12);
    const hold = await book(recep, { resource: R["PITCH-1"]!, start: at(d, "10:00"), end: at(d, "11:00"), holdMinutes: 5 });
    await admin`update app.bookings set hold_expires_at = now() - interval '1 minute' where id = ${hold}`;
    await admin`select app_private.expire_holds()`;
    expect(await statusOf(hold)).toBe("expired");
    const [r] = await sqlAs<{ r: string }>(mgr, "aal2", sql`select app.confirm_late_payment(${hold}::uuid, 'DEMO gateway webhook late') as r`);
    expect(r!.r).toBe("confirmed");
    expect(await statusOf(hold)).toBe("confirmed");
  });

  it("late payment: reports slot_unavailable (no double booking) if someone else took the slot", async () => {
    const d = addDays(D, 12);
    const hold = await book(recep, { resource: R["PITCH-2"]!, start: at(d, "10:00"), end: at(d, "11:00"), holdMinutes: 5 });
    await admin`update app.bookings set hold_expires_at = now() - interval '1 minute' where id = ${hold}`;
    await book(recep, { resource: R["FULL-DOME"]!, start: at(d, "10:30"), end: at(d, "11:30") }).catch(() => undefined);
    await book(recep, { resource: R["PITCH-2"]!, start: at(d, "10:00"), end: at(d, "11:00") });
    const [r] = await sqlAs<{ r: string }>(mgr, "aal2", sql`select app.confirm_late_payment(${hold}::uuid, 'DEMO gateway webhook late') as r`);
    expect(r!.r).toBe("slot_unavailable");
    expect(await statusOf(hold)).toBe("expired");
    expect(await overlapCount(V.orgId)).toBe(0);
  });
});

describe("state machine", () => {
  it("cancellation needs a reason, frees the slot and is recorded in history", async () => {
    const d = addDays(D, 13);
    const id = await book(recep, { resource: R["PITCH-1"]!, start: at(d, "18:00"), end: at(d, "19:00") });
    await expectSqlState(sqlAs(recep, "aal2", sql`select app.transition_booking(${id}::uuid, 'cancelled')`), "AW024");
    await sqlAs(recep, "aal2", sql`select app.transition_booking(${id}::uuid, 'cancelled', 'DEMO customer called')`);
    expect(await statusOf(id)).toBe("cancelled");
    await book(recep, { resource: R["FULL-DOME"]!, start: at(d, "18:00"), end: at(d, "19:00") });
    const hist = await admin`select from_status, to_status, reason from app.booking_status_history where booking_id = ${id} order by id`;
    expect(hist).toEqual([
      { from_status: null, to_status: "confirmed", reason: null },
      { from_status: "confirmed", to_status: "cancelled", reason: "DEMO customer called" },
    ]);
  });

  it("rejects invalid transitions and premature check-in", async () => {
    const d = addDays(D, 13);
    const id = await book(recep, { resource: R["PITCH-2"]!, start: at(d, "10:00"), end: at(d, "11:00") });
    await expectSqlState(sqlAs(recep, "aal2", sql`select app.transition_booking(${id}::uuid, 'held')`), "AW020");
    await expectSqlState(sqlAs(recep, "aal2", sql`select app.transition_booking(${id}::uuid, 'checked_in')`), "AW020");
    await expectSqlState(sqlAs(recep, "aal2", sql`select app.transition_booking(${id}::uuid, 'completed')`), "AW020");
  });

  it("history is append-only", async () => {
    await expectSqlState(admin`update app.booking_status_history set reason = 'x'`, "42501");
    await expectSqlState(admin`delete from app.booking_status_history`, "42501");
  });

  it("move is atomic: to a free slot it re-links; to a taken slot nothing changes", async () => {
    const d = addDays(D, 14);
    const a = await book(recep, { resource: R["PITCH-1"]!, start: at(d, "18:00"), end: at(d, "19:00") });
    await book(recep, { resource: R["PITCH-1"]!, start: at(d, "20:00"), end: at(d, "21:00") });
    await expectSqlState(
      sqlAs(recep, "aal2", sql`select app.move_booking(${a}::uuid, ${at(d, "20:00").toISOString()}::timestamptz,
                                                        ${at(d, "21:00").toISOString()}::timestamptz, 'DEMO request')`),
      "23P01",
    );
    expect(await statusOf(a)).toBe("confirmed");
    const [m] = await sqlAs<{ id: string }>(
      recep, "aal2",
      sql`select app.move_booking(${a}::uuid, ${at(d, "21:00").toISOString()}::timestamptz,
                                  ${at(d, "22:00").toISOString()}::timestamptz, 'DEMO request') as id`,
    );
    expect(await statusOf(a)).toBe("cancelled");
    const [n] = await admin`select moved_from_booking_id, status from app.bookings where id = ${m!.id}`;
    expect(n).toEqual({ moved_from_booking_id: a, status: "confirmed" });
  });
});

describe("recurring series", () => {
  it("preview flags conflicts; all-or-nothing by default; skip-conflicts books the rest", async () => {
    const from = futureDate(30);
    const weekday = new Date(`${from}T12:00:00Z`).getUTCDay() || 7;
    const to = addDays(from, 21); // 4 weekly occurrences
    await book(recep, { resource: R["PITCH-3"]!, start: at(addDays(from, 14), "19:00"), end: at(addDays(from, 14), "20:00") });

    const preview = await sqlAs<{ ok: boolean; problem: string | null }>(
      mgr, "aal2",
      sql`select ok, problem from app.preview_recurring(${R["PITCH-3"]!}::uuid, ${weekday}, '19:00', 60, ${from}::date, ${to}::date)`,
    );
    expect(preview.map((p) => p.ok)).toEqual([true, true, false, true]);
    expect(preview[2]!.problem).toBe("SLOT_UNAVAILABLE");
    const [{ n: before }] = (await admin`select count(*)::int as n from app.bookings where organization_id = ${V.orgId}`) as unknown as [{ n: number }];
    expect(before).toBeGreaterThan(0);

    await expectSqlState(
      sqlAs(mgr, "aal2", sql`select * from app.create_recurring(${R["PITCH-3"]!}::uuid, ${weekday}, '19:00', 60, ${from}::date, ${to}::date)`),
      "AW022",
    );
    const [{ n: afterFail }] = (await admin`select count(*)::int as n from app.bookings where organization_id = ${V.orgId}`) as unknown as [{ n: number }];
    expect(afterFail).toBe(before);

    const [res] = await sqlAs<{ created: number; skipped: number }>(
      mgr, "aal2",
      sql`select * from app.create_recurring(${R["PITCH-3"]!}::uuid, ${weekday}, '19:00', 60, ${from}::date, ${to}::date,
                                             1, 'academy', 'DEMO Academy', null, null, true)`,
    );
    expect(res).toMatchObject({ created: 3, skipped: 1 });
  });

  it("receptionists cannot create series", async () => {
    const from = futureDate(40);
    await expectSqlState(
      sqlAs(recep, "aal2", sql`select * from app.preview_recurring(${R["PITCH-1"]!}::uuid, 1, '10:00', 60, ${from}::date, ${addDays(from, 7)}::date)`),
      "42501",
    );
  });
});

describe("permissions and isolation", () => {
  const d = addDays(D, 15);
  it("only roles with bookings.create may book; operations may only block", async () => {
    await expectSqlState(book(V.members.accountant!.id, { resource: R["PITCH-1"]!, start: at(d, "10:00"), end: at(d, "11:00") }), "42501");
    await expectSqlState(book(V.members.operations!.id, { resource: R["PITCH-1"]!, start: at(d, "10:00"), end: at(d, "11:00") }), "42501");
    await expectSqlState(
      book(V.members.operations!.id, { resource: R["PITCH-1"]!, start: at(d, "10:00"), end: at(d, "11:00"), kind: "maintenance" }),
      "AW024",
    );
    await book(V.members.operations!.id, {
      resource: R["PITCH-1"]!, start: at(d, "10:00"), end: at(d, "11:00"), kind: "maintenance", reason: "DEMO net repair",
    });
  });

  it("staff without MFA (aal1) cannot book", async () => {
    await expectSqlState(book(recep, { resource: R["PITCH-2"]!, start: at(d, "12:00"), end: at(d, "13:00") }, "aal1"), "42501");
  });

  it("another organization can neither book nor see this organization's resources", async () => {
    const other = await bookingOrg(["receptionist"]);
    const otherRecep = other.members.receptionist!.id;
    await expectSqlState(book(otherRecep, { resource: R["PITCH-2"]!, start: at(d, "14:00"), end: at(d, "15:00") }), "42501");
    await expectSqlState(sqlAs(otherRecep, "aal2", sql`select * from app.get_availability(${R["PITCH-2"]!}::uuid, ${d}::date)`), "42501");
    const seen = await asUser(otherRecep, "aal2", (tx) => tx.select().from(bookings));
    expect(seen.every((b) => b.organizationId === other.orgId)).toBe(true);
  });

  it("read-only roles can read bookings; nobody can write booking tables directly", async () => {
    const seen = await asUser(V.members.accountant!.id, "aal2", (tx) => tx.select().from(bookings));
    expect(seen.length).toBeGreaterThan(0);
    await expectSqlState(
      asUser(mgr, "aal2", (tx) => tx.execute(sql`update app.bookings set status = 'cancelled'`)),
      "42501",
    );
    await expectSqlState(
      asUser(mgr, "aal2", (tx) => tx.execute(sql`update app.booking_resource_allocations set active = false`)),
      "42501",
    );
  });

  it("unit mapping cannot change while a resource has upcoming bookings", async () => {
    await expectSqlState(
      admin`insert into app.facility_resource_mappings (organization_id, resource_id, physical_unit_id)
            values (${V.orgId}, ${R["PITCH-1"]!}, ${V.units["OUT-1"]!})`,
      "AW031",
    );
  });

  it("pricing rules with the same priority cannot overlap", async () => {
    await expectSqlState(
      admin`insert into app.pricing_rules (organization_id, resource_id, name, weekdays, start_time, end_time, price_per_slot_minor)
            values (${V.orgId}, ${R["PITCH-1"]!}, 'DEMO clash', '{1}', '16:00', '18:00', 1)`,
      "AW030",
    );
  });
});
