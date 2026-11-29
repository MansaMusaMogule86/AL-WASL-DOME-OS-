/**
 * Operations pages (migration 1300): check-in reversal and whole-series cancellation.
 * Reuses the booking fixtures; every assertion goes through the SQL functions as a real role.
 */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import { at, book, bookingOrg, futureDate, overlapCount, statusOf, type Venue } from "./booking-fixtures";
import { admin, expectSqlState, sqlAs } from "./helpers";

let V: Venue;
let R: Venue["resources"];
let mgr: string;
let recep: string;
const D = futureDate(40);

beforeAll(async () => {
  V = await bookingOrg();
  R = V.resources;
  mgr = V.members.manager!.id;
  recep = V.members.receptionist!.id;
});

describe("check-in reversal", () => {
  it("manager can reverse with a reason; reception cannot; a reason is mandatory", async () => {
    const id = await book(recep, { resource: R["PITCH-1"]!, start: at(D, "18:00"), end: at(D, "19:00") });
    await admin`update app.bookings set status = 'checked_in' where id = ${id}`;

    await expectSqlState(sqlAs(recep, "aal2", sql`select app.transition_booking(${id}::uuid, 'confirmed', 'DEMO wrong guest')`), "42501");
    await expectSqlState(sqlAs(mgr, "aal2", sql`select app.transition_booking(${id}::uuid, 'confirmed')`), "AW024");
    expect(await statusOf(id)).toBe("checked_in");

    await sqlAs(mgr, "aal2", sql`select app.transition_booking(${id}::uuid, 'confirmed', 'DEMO wrong guest')`);
    expect(await statusOf(id)).toBe("confirmed");
    const history = await admin`select from_status, to_status, reason from app.booking_status_history where booking_id = ${id} order by id desc limit 1`;
    expect(history[0]).toMatchObject({ from_status: "checked_in", to_status: "confirmed", reason: "DEMO wrong guest" });
  });

  it("only checked-in bookings can be reversed; other transitions are unchanged", async () => {
    const id = await book(recep, { resource: R["PITCH-2"]!, start: at(D, "18:00"), end: at(D, "19:00") });
    await expectSqlState(sqlAs(mgr, "aal2", sql`select app.transition_booking(${id}::uuid, 'confirmed', 'DEMO nothing to reverse')`), "AW020");
    await expectSqlState(sqlAs(recep, "aal2", sql`select app.transition_booking(${id}::uuid, 'checked_in')`), "AW020"); // too early
  });
});

describe("cancel recurring series", () => {
  const weekday = new Date(`${addDays(D, 7)}T12:00:00Z`).getUTCDay() || 7;

  it("releases every upcoming occurrence, ends the series and frees the ground", async () => {
    const from = addDays(D, 7);
    const to = addDays(from, 14); // 3 weekly dates
    const [s] = await sqlAs<{ series_id: string; created: number }>(
      mgr, "aal2",
      sql`select * from app.create_recurring(${R["PITCH-3"]!}::uuid, ${weekday}, '20:00', 60, ${from}::date, ${to}::date)`,
    );
    expect(s!.created).toBe(3);

    await expectSqlState(sqlAs(mgr, "aal2", sql`select app.cancel_recurring_series(${s!.series_id}::uuid, '  ')`), "AW024");
    await expectSqlState(sqlAs(recep, "aal2", sql`select app.cancel_recurring_series(${s!.series_id}::uuid, 'DEMO ended')`), "42501");

    const [n] = await sqlAs<{ n: number }>(mgr, "aal2", sql`select app.cancel_recurring_series(${s!.series_id}::uuid, 'DEMO academy ended') as n`);
    expect(Number(n!.n)).toBe(3);

    const rows = await admin`select status, cancellation_reason from app.bookings where recurring_booking_id = ${s!.series_id}`;
    expect(rows.map((r) => r.status)).toEqual(["cancelled", "cancelled", "cancelled"]);
    expect(rows[0]!.cancellation_reason).toBe("DEMO academy ended");
    const [series] = await admin`select status from app.recurring_bookings where id = ${s!.series_id}`;
    expect(series!.status).toBe("cancelled");
    const [active] = await admin`select count(*)::int as n from app.booking_resource_allocations a join app.bookings b on b.id = a.booking_id
                                  where b.recurring_booking_id = ${s!.series_id} and a.active`;
    expect(active!.n).toBe(0);
    expect(await overlapCount(V.orgId)).toBe(0);

    // The ground is bookable again.
    await book(recep, { resource: R["PITCH-3"]!, start: at(from, "20:00"), end: at(from, "21:00") });
  });

  it("is idempotent: a second cancel releases nothing and does not fail", async () => {
    const from = addDays(D, 21);
    const [s] = await sqlAs<{ series_id: string }>(
      mgr, "aal2",
      sql`select * from app.create_recurring(${R["PITCH-1"]!}::uuid, ${weekday}, '21:00', 60, ${from}::date, ${from}::date)`,
    );
    await sqlAs(mgr, "aal2", sql`select app.cancel_recurring_series(${s!.series_id}::uuid, 'DEMO first')`);
    const [again] = await sqlAs<{ n: number }>(mgr, "aal2", sql`select app.cancel_recurring_series(${s!.series_id}::uuid, 'DEMO second') as n`);
    expect(Number(again!.n)).toBe(0);
  });
});
