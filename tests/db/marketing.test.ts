/** D-059: marketing & communications (migrations 2400+). */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { at, book, bookingOrg, futureDate } from "./booking-fixtures";
import { admin, expectSqlState, orgWithRoles, sqlAs } from "./helpers";

let O: Awaited<ReturnType<typeof orgWithRoles>>;
let O2: Awaited<ReturnType<typeof orgWithRoles>>;
let owner: string, recep: string, mkt: string, cust: string;
const q = <T extends Record<string, unknown> = Record<string, unknown>>(u: string, s: ReturnType<typeof sql>) => sqlAs<T>(u, "aal2", s);

beforeAll(async () => {
  O = await orgWithRoles(["receptionist", "marketing"], "mkt");
  O2 = await orgWithRoles([], "mkt2");
  owner = O.owner.id; recep = O.members.receptionist!.id; mkt = O.members.marketing!.id;
  cust = (await admin`insert into app.customers (organization_id, full_name, phone, email, marketing_consent, consent_at, created_by)
    values (${O.orgId}, 'DEMO Mo Customer', '+971501239876', 'mo.demo@example.com', true, now(), ${owner}) returning id`)[0]!.id as string;
});

describe("message desk log", () => {
  it("links messages to customers; marketing cannot read the log; an automation key is logged once; other orgs isolated", async () => {
    const log = (u: string, extra: ReturnType<typeof sql> = sql``) => q<{ id: string }>(u, sql`insert into app.communications
      (organization_id, customer_id, contact_name, contact_phone, channel, direction, body, created_by)
      values (${O.orgId}::uuid, ${cust}::uuid, 'DEMO Mo', '+971501239876', 'whatsapp', 'outbound', 'DEMO hello', ${u}::uuid) returning id ${extra}`);
    const [m] = await log(recep);
    expect((await admin`select customer_id from app.communications where id = ${m!.id}`)[0]!.customer_id).toBe(cust);
    await expectSqlState(log(mkt), "42501");                                         // marketing role may not log messages
    expect(await q(mkt, sql`select id from app.communications where id = ${m!.id}::uuid`)).toHaveLength(0);
    expect(await q(O2.owner.id, sql`select id from app.communications where id = ${m!.id}::uuid`)).toHaveLength(0);
    // the customer must belong to the same organization
    await expectSqlState(q(O2.owner.id, sql`insert into app.communications (organization_id, customer_id, contact_phone, channel, body, created_by)
      values (${O2.orgId}::uuid, ${cust}::uuid, '+971501239876', 'whatsapp', 'x', ${O2.owner.id}::uuid)`), "23503");
    // automation keys are unique per organization (admin path used by migration 2440's function)
    const key = `booking_reminder:${cust}`;
    await admin`insert into app.communications (organization_id, contact_phone, channel, body, automation_key) values (${O.orgId}, '+971501239876', 'whatsapp', 'r', ${key})`;
    await expectSqlState(admin`insert into app.communications (organization_id, contact_phone, channel, body, automation_key) values (${O.orgId}, '+971501239876', 'whatsapp', 'r', ${key})`, "23505");
    await expectSqlState(admin`insert into app.communications (organization_id, contact_phone, channel, body, automation_key) values (${O.orgId}, '+971501239876', 'whatsapp', 'r', 'not a key')`, "23514");
  });
});

describe("coupons", () => {
  it("percent with cap and minimum; one per booking; total and per-customer limits; validity; void frees the use", async () => {
    const B = await bookingOrg(["manager", "receptionist", "marketing", "operations"]);
    const mk = B.members.marketing!.id, rc = B.members.receptionist!.id, op = B.members.operations!.id;
    const coupon = (u: string, code: string, kind: string, o: { pct?: number; amt?: number; cap?: number; min?: number; max?: number; per?: number; from?: string; to?: string } = {}) =>
      q<{ id: string }>(u, sql`insert into app.coupons (organization_id, code, name, kind, percent_bps, amount_minor, cap_minor, min_booking_minor, max_uses,
        max_uses_per_customer, valid_from, valid_to, created_by) values (${B.orgId}::uuid, ${code}, ${`DEMO ${code}`}, ${kind}, ${o.pct ?? null}::int, ${o.amt ?? null}::bigint,
        ${o.cap ?? null}::bigint, ${o.min ?? null}::bigint, ${o.max ?? null}::int, ${o.per ?? null}::int, ${o.from ?? null}::date, ${o.to ?? null}::date, ${u}::uuid) returning id`);
    await coupon(mk, " welcome20 ", "percent", { pct: 2000, cap: 5000, max: 2, per: 1 });
    expect((await admin`select code from app.coupons where organization_id = ${B.orgId} and code = 'WELCOME20'`)).toHaveLength(1);
    await expectSqlState(coupon(mk, "WELCOME20", "percent", { pct: 1000 }), "23505");
    await expectSqlState(coupon(rc, "RECEP1", "fixed", { amt: 100 }), "42501");
    await expectSqlState(coupon(mk, "BAD1", "percent", { amt: 100 }), "23514");
    await coupon(mk, "BIG50", "fixed", { amt: 5000, min: 40000 });
    await coupon(mk, "OLD10", "percent", { pct: 1000, from: "2020-01-01", to: "2020-01-31" });
    const d = futureDate(22);
    const mkb = async (res: string, from: string, to: string) => {
      const id = await book(rc, { resource: B.resources[res]!, start: at(d, from), end: at(d, to) });
      return String((await admin`select reference from app.bookings where id = ${id}`)[0]!.reference);
    };
    const redeem = (u: string, code: string, ref: string) => q<{ id: string }>(u, sql`select app.redeem_coupon(${B.orgId}::uuid, ${code}, ${ref}) as id`);
    const r1 = await mkb("PITCH-1", "18:00", "20:00");   // 4 peak slots × 150 = 600 → 20% = 120, capped at 50
    const [x1] = await redeem(rc, "welcome20", r1);
    expect((await admin`select discount_minor, booking_minor from app.coupon_redemptions where id = ${x1!.id}`)[0]).toMatchObject({ discount_minor: "5000", booking_minor: "60000" });
    await expectSqlState(redeem(rc, "BIG50", r1), "23505");                      // one coupon per booking
    const r2 = await mkb("PITCH-2", "18:00", "19:00");   // same customer phone (fixture) → per-customer limit
    await expectSqlState(redeem(rc, "WELCOME20", r2), "AW103");
    await expectSqlState(redeem(rc, "BIG50", r2), "AW102");                      // 300 < 400 minimum
    await expectSqlState(redeem(rc, "OLD10", r2), "AW101");
    await expectSqlState(redeem(rc, "NOPE", r2), "AW100");
    await expectSqlState(redeem(op, "WELCOME20", r2), "42501");
    // void frees the per-customer use
    await expectSqlState(q(rc, sql`select app.void_coupon_redemption(${x1!.id}::uuid, 'DEMO mistake')`), "42501");
    await q(mk, sql`select app.void_coupon_redemption(${x1!.id}::uuid, 'DEMO wrong booking')`);
    await redeem(rc, "WELCOME20", r2);
    await expectSqlState(admin`update app.coupon_redemptions set discount_minor = 1 where id = ${x1!.id}`, "AW070");
    expect(await q(O2.owner.id, sql`select id from app.coupons where organization_id = ${B.orgId}::uuid`)).toHaveLength(0);
    expect(await q(op, sql`select id from app.coupons where organization_id = ${B.orgId}::uuid`)).toHaveLength(0);
  });
});
