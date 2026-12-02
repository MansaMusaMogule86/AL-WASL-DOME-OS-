/** D-065: Stripe Checkout settlement (migration 2610): portal holds, sessions, webhook-only settle as app_server. */
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { at, bookingOrg, futureDate } from "./booking-fixtures";
import { admin, appSql, createUser, expectSqlState, sqlAs } from "./helpers";

const q = <T extends Record<string, unknown> = Record<string, unknown>>(u: string, s: ReturnType<typeof sql>) => sqlAs<T>(u, "aal1", s);
const staff = <T extends Record<string, unknown> = Record<string, unknown>>(u: string, s: ReturnType<typeof sql>) => sqlAs<T>(u, "aal2", s);
const settle = (session: string, event: string, kind: string, amount: number, currency = "aed", ref = "pi_DEMO123") =>
  appSql`select app_webhook.stripe_settle(${session}, ${event}, ${kind}, ${amount}, ${currency}, ${ref}) as r`.then((r) => r[0]!.r as string);

describe("online payments", () => {
  it("required mode: pending hold → checkout → webhook settles once, confirms the booking and records a receipt", async () => {
    const B = await bookingOrg(["manager", "receptionist", "accountant"]);
    const p1 = B.resources["PITCH-1"]!;
    await admin`update app.facility_resources set is_online_bookable = true where id = ${p1}`;
    await staff(B.owner.id, sql`select app.set_portal_settings(${B.orgId}::uuid, true, 14, 3, 24, null, null, 'required')`);
    const cust = await createUser("payer");
    await q(cust.id, sql`select app.portal_join(${B.orgId}::uuid, 'DEMO Payer', '+971500000301', false)`);
    const d = futureDate(4);
    const book = (fn: "portal_book" | "portal_book_online", h1: string, h2: string, key: string) =>
      q<{ id: string }>(cust.id, sql`select app.${sql.raw(fn)}(${p1}::uuid, ${at(d, h1).toISOString()}::timestamptz, ${at(d, h2).toISOString()}::timestamptz, ${key}, null) as id`);
    await expectSqlState(book("portal_book", "10:00", "11:00", "pay-key-0001"), "AW117");           // pay-at-venue refused
    const [b1] = await book("portal_book_online", "10:00", "11:00", "pay-key-0002");
    const [bk] = await admin`select status, hold_expires_at > now() + interval '30 minutes' as long_hold from app.bookings where id = ${b1!.id}`;
    expect([bk!.status, bk!.long_hold]).toEqual(["pending_payment", true]);

    const [start] = await q<{ online_payment_id: string; amount_minor: string; currency: string }>(cust.id, sql`select * from app.portal_pay_start(${b1!.id}::uuid)`);
    expect([start!.amount_minor, start!.currency]).toEqual(["20000", "AED"]);
    const other = await createUser("intruder");
    await expectSqlState(q(other.id, sql`select app.portal_pay_attach(${start!.online_payment_id}::uuid, 'cs_test_abcdefghij12', 'https://checkout.stripe.com/x', now())`), "AW023");
    await q(cust.id, sql`select app.portal_pay_attach(${start!.online_payment_id}::uuid, 'cs_test_abcdefghij12', 'https://checkout.stripe.com/x', now() + interval '31 minutes')`);

    // only the webhook role can settle
    await expectSqlState(q(cust.id, sql`select app_webhook.stripe_settle('cs_test_abcdefghij12', 'evt_DEMO000001', 'paid', 20000, 'aed', 'pi_x')`), "42501");
    expect(await settle("cs_test_unknown00000", "evt_DEMO000000", "paid", 20000)).toBe("unknown_session");
    expect(await settle("cs_test_abcdefghij12", "evt_DEMO000001", "paid", 20000)).toBe("paid");
    expect(await settle("cs_test_abcdefghij12", "evt_DEMO000001", "paid", 20000)).toBe("duplicate");
    expect(await settle("cs_test_abcdefghij12", "evt_DEMO000002", "paid", 20000)).toBe("duplicate");
    const [after] = await admin`select status from app.bookings where id = ${b1!.id}`;
    expect(after!.status).toBe("confirmed");
    const pays = await admin`select method, amount_minor, reference, receipt_number from app.payments where booking_id = ${b1!.id}`;
    expect(pays.map((p) => [p.method, p.amount_minor, p.reference])).toEqual([["online_card", "20000", "pi_DEMO123"]]);
    const audit = await admin`select actor_type, reason from app.audit_logs where entity_type = 'payments' and entity_id = ${pays[0]!.id ?? ""} or (entity_type = 'online_payments' and entity_id = ${start!.online_payment_id} and action = 'online_payments.update') order by occurred_at desc limit 1`;
    expect(audit[0]?.actor_type).toBe("system");
    expect(String(audit[0]?.reason)).toContain("Stripe webhook evt_DEMO000001");
    await expectSqlState(q(cust.id, sql`select * from app.portal_pay_start(${b1!.id}::uuid)`), "AW073");   // nothing left to pay

    // amount mismatch is never recorded as a payment
    const [b2] = await book("portal_book_online", "12:00", "13:00", "pay-key-0003");
    const [s2] = await q<{ online_payment_id: string }>(cust.id, sql`select * from app.portal_pay_start(${b2!.id}::uuid)`);
    await q(cust.id, sql`select app.portal_pay_attach(${s2!.online_payment_id}::uuid, 'cs_test_mismatch0001', 'https://checkout.stripe.com/y', now())`);
    expect(await settle("cs_test_mismatch0001", "evt_DEMO000003", "paid", 100)).toBe("amount_mismatch");
    expect((await admin`select count(*)::int as n from app.payments where booking_id = ${b2!.id}`)[0]!.n).toBe(0);
    // expired session
    const [b3] = await book("portal_book_online", "14:00", "15:00", "pay-key-0004");
    const [s3] = await q<{ online_payment_id: string }>(cust.id, sql`select * from app.portal_pay_start(${b3!.id}::uuid)`);
    await q(cust.id, sql`select app.portal_pay_attach(${s3!.online_payment_id}::uuid, 'cs_test_expired00001', 'https://checkout.stripe.com/z', now())`);
    expect(await settle("cs_test_expired00001", "evt_DEMO000004", "expired", 0)).toBe("expired");
    // a payment for a hold that already expired is recorded but flagged for refund
    await admin`update app.bookings set hold_expires_at = now() - interval '1 minute' where id = ${b3!.id}`;
    await admin`update app.online_payments set status = 'open', provider_event_id = null where id = ${s3!.online_payment_id}`;
    expect(await settle("cs_test_expired00001", "evt_DEMO000005", "paid", 20000)).toBe("paid_needs_refund");
    expect((await admin`select status from app.bookings where id = ${b3!.id}`)[0]!.status).toBe("expired");
    expect((await admin`select needs_refund from app.online_payments where id = ${s3!.online_payment_id}`)[0]!.needs_refund).toBe(true);
    // staff with invoices.read see online payments; app_server still has no table access
    expect((await staff(B.members.accountant!.id, sql`select id from app.online_payments where organization_id = ${B.orgId}::uuid`)).length).toBe(3);
    await expectSqlState(appSql`select id from app.online_payments limit 1`, "42501");
  });
});
