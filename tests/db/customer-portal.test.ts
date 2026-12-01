/** D-064: customer portal (migration 2600) — join, own data only, online booking through the engine, limits, cancellation. */
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { at, bookingOrg, futureDate } from "./booking-fixtures";
import { admin, createUser, expectSqlState, sqlAs } from "./helpers";

const q = <T extends Record<string, unknown> = Record<string, unknown>>(u: string, s: ReturnType<typeof sql>) => sqlAs<T>(u, "aal1", s);
const staff = <T extends Record<string, unknown> = Record<string, unknown>>(u: string, s: ReturnType<typeof sql>) => sqlAs<T>(u, "aal2", s);

describe("customer portal", () => {
  it("join, book, list, cancel; strangers and staff are kept out", async () => {
    const B = await bookingOrg(["manager", "receptionist"]);
    const mg = B.members.manager!.id, rc = B.members.receptionist!.id;
    const p1 = B.resources["PITCH-1"]!;
    const alice = await createUser("alice"), bob = await createUser("bob");
    await admin`update auth.users set email_confirmed_at = now() where id = ${alice.id}`;
    const join = (u: string, name: string, phone: string) =>
      q<{ id: string }>(u, sql`select app.portal_join(${B.orgId}::uuid, ${name}, ${phone}, false) as id`);

    // portal off → nothing
    await expectSqlState(join(alice.id, "DEMO Alice", "+971500000101"), "42501");
    await expectSqlState(staff(rc, sql`select app.set_portal_settings(${B.orgId}::uuid, true, 7, 2, 24, null, null)`), "42501");   // not organization.settings
    await staff(B.owner.id, sql`select app.set_portal_settings(${B.orgId}::uuid, true, 7, 2, 24, 'DEMO welcome', null)`);
    expect((await q(alice.id, sql`select organization_id, joined from app.portal_status()`)).find((r) => r.organization_id === B.orgId)?.joined).toBe(false);

    // an existing CRM row with Alice's confirmed e-mail is linked, not duplicated
    const [crm] = await staff<{ id: string }>(mg, sql`insert into app.customers (organization_id, full_name, email, created_by)
      values (${B.orgId}::uuid, 'DEMO Alice CRM', ${alice.email}, ${mg}::uuid) returning id`);
    const [a] = await join(alice.id, "DEMO Alice", "+971500000101");
    expect(a!.id).toBe(crm!.id);
    // Bob cannot claim Alice's phone; staff cannot join as customers
    await expectSqlState(join(bob.id, "DEMO Bob", "+971500000101"), "AW111");
    await expectSqlState(staff(mg, sql`select app.portal_join(${B.orgId}::uuid, 'DEMO M', '+971500000109', false)`), "AW112");
    await join(bob.id, "DEMO Bob", "+971500000102");
    // customers have no dashboard rights and no direct table access
    expect(await q(alice.id, sql`select id from app.customers`)).toEqual([]);
    expect(await q(alice.id, sql`select app.my_permissions(${B.orgId}::uuid)`)).toEqual([]);

    // only online-bookable resources, online availability within the window
    expect(await q(alice.id, sql`select code from app.portal_resources(${B.orgId}::uuid)`)).toEqual([]);
    await admin`update app.facility_resources set is_online_bookable = true where id = ${p1}`;
    expect((await q(alice.id, sql`select code from app.portal_resources(${B.orgId}::uuid)`)).map((r) => r.code)).toEqual(["PITCH-1"]);
    const d = futureDate(3);
    const slots = await q<{ status: string }>(alice.id, sql`select status from app.portal_availability(${p1}::uuid, ${d}::date)`);
    expect(slots.some((s) => s.status === "available")).toBe(true);
    await expectSqlState(q(alice.id, sql`select * from app.portal_availability(${p1}::uuid, ${futureDate(9)}::date)`), "AW114");

    const desk = async (resource: string, start: Date, end: Date) => (await sqlAs<{ id: string }>(rc, "aal2", sql`select app.create_booking(
      ${resource}::uuid, ${start.toISOString()}::timestamptz, ${end.toISOString()}::timestamptz, 'customer', 'reception', null::int, null,
      'DEMO Alice', '+971500000101', null, null) as id`))[0]!.id;
    const bk = (u: string, h1: string, h2: string, key: string, day = d) =>
      q<{ id: string }>(u, sql`select app.portal_book(${p1}::uuid, ${at(day, h1).toISOString()}::timestamptz, ${at(day, h2).toISOString()}::timestamptz, ${key}, 'DEMO note') as id`);
    const [b1] = await bk(alice.id, "10:00", "11:00", "portal-key-0001");
    expect((await bk(alice.id, "10:00", "11:00", "portal-key-0001"))[0]!.id).toBe(b1!.id);          // idempotent
    const [row] = await admin`select status, channel, contact_phone, price_total_minor from app.bookings where id = ${b1!.id}`;
    expect([row!.status, row!.channel, row!.contact_phone, row!.price_total_minor]).toEqual(["confirmed", "online", "+971500000101", "20000"]);
    await expectSqlState(bk(bob.id, "10:30", "11:30", "portal-key-0002"), "23P01");                  // the engine refuses overlaps
    await bk(alice.id, "12:00", "13:00", "portal-key-0003");
    await expectSqlState(bk(alice.id, "14:00", "15:00", "portal-key-0004"), "AW115");                // max 2 active
    await expectSqlState(bk(alice.id, "10:00", "11:00", "portal-key-0005", futureDate(9)), "AW114");

    // own bookings only (incl. those made by reception for the same phone)
    await desk(B.resources["PITCH-2"]!, at(d, "16:00"), at(d, "17:00"));
    expect((await q(alice.id, sql`select reference from app.portal_bookings(${B.orgId}::uuid)`)).length).toBe(3);
    expect((await q(bob.id, sql`select reference from app.portal_bookings(${B.orgId}::uuid)`)).length).toBe(0);
    await expectSqlState(q(bob.id, sql`select app.portal_cancel(${b1!.id}::uuid, 'x')`), "AW023");
    await q(alice.id, sql`select app.portal_cancel(${b1!.id}::uuid, 'DEMO change of plans')`);
    expect((await admin`select status from app.bookings where id = ${b1!.id}`)[0]!.status).toBe("cancelled");
    // within the notice period → reception only
    const t0 = Math.ceil((Date.now() + 3 * 3600_000) / 1800_000) * 1800_000;
    const soon = await desk(B.resources["PITCH-3"]!, new Date(t0), new Date(t0 + 3600_000)).catch(() => null);   // may fall outside opening hours
    if (soon) await expectSqlState(q(alice.id, sql`select app.portal_cancel(${soon}::uuid, 'late')`), "AW116");

    const me = (await q<{ me: { customer: { full_name: string }; settings: { max_active: number } } }>(alice.id, sql`select app.portal_me(${B.orgId}::uuid) as me`))[0]!.me;
    expect([me.customer.full_name, me.settings.max_active]).toEqual(["DEMO Alice CRM", 2]);
    await expectSqlState(q(alice.id, sql`select app.portal_update_me(${B.orgId}::uuid, 'DEMO Alice', '+971500000102', false)`), "AW111");
    // turning the portal off closes it immediately
    await staff(B.owner.id, sql`select app.set_portal_settings(${B.orgId}::uuid, false, 7, 2, 24, null, null)`);
    await expectSqlState(q(alice.id, sql`select app.portal_me(${B.orgId}::uuid)`), "42501");
  });
});
