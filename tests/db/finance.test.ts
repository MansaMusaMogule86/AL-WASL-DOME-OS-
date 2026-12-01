/** D-060: finance (migrations 2500+). */
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { at, book, bookingOrg, futureDate, statusOf } from "./booking-fixtures";
import { admin, expectSqlState, sqlAs } from "./helpers";

const q = <T extends Record<string, unknown> = Record<string, unknown>>(u: string, s: ReturnType<typeof sql>) => sqlAs<T>(u, "aal2", s);

describe("booking payments", () => {
  it("part payments up to the price; receipts; full payment confirms a held booking; reversal frees the balance; isolation", async () => {
    const B = await bookingOrg(["manager", "receptionist", "accountant", "operations", "marketing"]);
    const rc = B.members.receptionist!.id, ac = B.members.accountant!.id, op = B.members.operations!.id;
    const d = futureDate(28);
    const held = await book(rc, { resource: B.resources["PITCH-1"]!, start: at(d, "10:00"), end: at(d, "11:00"), holdMinutes: 30 });   // 2 slots × AED 100
    const ref = String((await admin`select reference from app.bookings where id = ${held}`)[0]!.reference);
    const today = String((await admin`select (now() at time zone 'Asia/Dubai')::date::text as d`)[0]!.d);
    const pay = (u: string, amount: number, method = "cash", on = today) =>
      q<{ id: string }>(u, sql`select app.record_booking_payment(${B.orgId}::uuid, ${ref.toLowerCase()}, ${method}, ${amount}::bigint, ${on}::date, null, null) as id`);

    await expectSqlState(pay(op, 5000), "42501");                          // operations does not take money
    const [p1] = await pay(rc, 5000);
    const [r1] = await admin`select receipt_number, booking_id, academy_id, is_demo from app.payments where id = ${p1!.id}`;
    expect(r1!.receipt_number).toMatch(/^RCT-\d{4}-\d{5}$/);
    expect([r1!.booking_id, r1!.academy_id]).toEqual([held, null]);
    expect(await statusOf(held)).toBe("held");                             // part payment does not confirm
    await expectSqlState(pay(rc, 15001), "AW073");                         // more than the balance
    await expectSqlState(pay(rc, 0), "AW073");
    await expectSqlState(pay(rc, 100, "cash", "2999-01-01"), "AW013");
    const [p2] = await pay(rc, 15000, "card_terminal");
    expect(await statusOf(held)).toBe("confirmed");                       // fully paid ⇒ confirmed by the engine
    const bal = async () => (await q<{ paid_minor: string; balance_minor: string; payment_status: string }>(rc,
      sql`select paid_minor, balance_minor, payment_status from app.booking_balances where booking_id = ${held}::uuid`))[0]!;
    expect(await bal()).toEqual({ paid_minor: "20000", balance_minor: "0", payment_status: "paid" });
    await expectSqlState(pay(rc, 1), "AW073");

    // payments are immutable; reversal needs invoices.issue and a reason, and frees the balance
    await expectSqlState(admin`update app.payments set amount_minor = 1 where id = ${p2!.id}`, "AW070");
    await expectSqlState(q(rc, sql`select app.reverse_payment(${p2!.id}::uuid, 'wrong card')`), "42501");
    await q(ac, sql`select app.reverse_payment(${p2!.id}::uuid, 'DEMO charged twice')`);
    expect(await bal()).toEqual({ paid_minor: "5000", balance_minor: "15000", payment_status: "partial" });

    // other organizations cannot see or pay it; a cancelled booking takes no payment
    const C = await bookingOrg(["receptionist"]);
    expect(await q(C.members.receptionist!.id, sql`select * from app.booking_balances where booking_id = ${held}::uuid`)).toHaveLength(0);
    await expectSqlState(q(C.members.receptionist!.id, sql`select app.record_booking_payment(${C.orgId}::uuid, ${ref}, 'cash', 100, ${today}::date, null, null)`), "AW023");
    const other = await book(rc, { resource: B.resources["PITCH-2"]!, start: at(d, "12:00"), end: at(d, "13:00") });
    await q(B.members.manager!.id, sql`select app.transition_booking(${other}::uuid, 'cancelled', 'DEMO test')`);
    const oref = String((await admin`select reference from app.bookings where id = ${other}`)[0]!.reference);
    await expectSqlState(q(rc, sql`select app.record_booking_payment(${B.orgId}::uuid, ${oref}, 'cash', 100, ${today}::date, null, null)`), "AW091");
  });
});
