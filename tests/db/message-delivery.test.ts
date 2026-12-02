/** D-066: provider delivery (migration 2620): settings gate, send-once log, customer booking confirmations. */
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { at, bookingOrg, futureDate } from "./booking-fixtures";
import { admin, createUser, expectSqlState, sqlAs } from "./helpers";

const q = <T extends Record<string, unknown> = Record<string, unknown>>(u: string, s: ReturnType<typeof sql>) => sqlAs<T>(u, "aal1", s);
const staff = <T extends Record<string, unknown> = Record<string, unknown>>(u: string, s: ReturnType<typeof sql>) => sqlAs<T>(u, "aal2", s);

describe("message delivery", () => {
  it("staff send once when switched on; customers only get their own generated confirmation", async () => {
    const B = await bookingOrg(["manager", "receptionist", "marketing"]);
    const mg = B.members.manager!.id, mk = B.members.marketing!.id;
    const [m] = await staff<{ id: string }>(mg, sql`insert into app.communications (organization_id, contact_name, contact_email, channel, direction, subject, body, created_by)
      values (${B.orgId}::uuid, 'DEMO A', 'a@example.com', 'email', 'outbound', 'DEMO hi', 'DEMO body', ${mg}::uuid) returning id`);
    await expectSqlState(staff(mg, sql`select * from app.delivery_prepare(${m!.id}::uuid)`), "AW118");     // off by default
    await expectSqlState(staff(mg, sql`select app.set_delivery_settings(${B.orgId}::uuid, true, false, true, null, 'en')`), "42501");
    await staff(B.owner.id, sql`select app.set_delivery_settings(${B.orgId}::uuid, true, false, true, null, 'en')`);
    const [p] = await staff<{ to_address: string; body: string }>(mg, sql`select * from app.delivery_prepare(${m!.id}::uuid)`);
    expect([p!.to_address, p!.body]).toEqual(["a@example.com", "DEMO body"]);
    await expectSqlState(staff(mk, sql`select * from app.delivery_prepare(${m!.id}::uuid)`), "42501");   // marketing has no communications.manage
    await staff(mg, sql`select app.record_delivery(${m!.id}::uuid, 'resend', 'failed', null, 'DEMO timeout')`);
    await staff(mg, sql`select app.record_delivery(${m!.id}::uuid, 'resend', 'sent', 're_DEMO1', null)`);
    await expectSqlState(staff(mg, sql`select app.record_delivery(${m!.id}::uuid, 'resend', 'sent', 're_DEMO2', null)`), "23505");   // once
    await expectSqlState(staff(mg, sql`select * from app.delivery_prepare(${m!.id}::uuid)`), "AW119");
    const [st] = await staff<{ status: string }>(mg, sql`select * from app.delivery_status(${B.orgId}::uuid, array[${m!.id}]::uuid[])`);
    expect(st!.status).toBe("sent");
    await expectSqlState(admin`update app.message_deliveries set error = 'x' where communication_id = ${m!.id}`, "AW070");

    // customer confirmation
    const p1 = B.resources["PITCH-1"]!;
    await admin`update app.facility_resources set is_online_bookable = true where id = ${p1}`;
    await staff(B.owner.id, sql`select app.set_portal_settings(${B.orgId}::uuid, true, 14, 3, 24, null, null)`);
    const cust = await createUser("conf");
    await admin`update auth.users set email_confirmed_at = now() where id = ${cust.id}`;
    await q(cust.id, sql`select app.portal_join(${B.orgId}::uuid, 'DEMO Conf', '+971500000401', false)`);
    const d = futureDate(5);
    const [bk] = await q<{ id: string }>(cust.id, sql`select app.portal_book(${p1}::uuid, ${at(d, "18:00").toISOString()}::timestamptz,
      ${at(d, "19:00").toISOString()}::timestamptz, 'conf-key-0001', null) as id`);
    const conf = await q<{ communication_id: string; channel: string; to_address: string; body: string }>(cust.id, sql`select * from app.portal_confirmation(${bk!.id}::uuid, 'en')`);
    expect(conf.map((c) => [c.channel, c.to_address])).toEqual([["email", cust.email]]);
    expect(conf[0]!.body).toContain("is confirmed");
    expect(await q(cust.id, sql`select * from app.portal_confirmation(${bk!.id}::uuid, 'en')`)).toEqual([]);   // once per booking
    await q(cust.id, sql`select app.record_delivery(${conf[0]!.communication_id}::uuid, 'resend', 'sent', 're_DEMO3', null)`);
    // the customer cannot record deliveries for other messages, nor confirm someone else's booking
    await expectSqlState(q(cust.id, sql`select app.record_delivery(${m!.id}::uuid, 'resend', 'failed', null, 'x')`), "42501");
    const other = await createUser("conf2");
    await q(other.id, sql`select app.portal_join(${B.orgId}::uuid, 'DEMO Other', '+971500000402', false)`);
    await expectSqlState(q(other.id, sql`select * from app.portal_confirmation(${bk!.id}::uuid, 'en')`), "AW023");
  });
});
