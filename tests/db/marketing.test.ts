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

describe("promotions", () => {
  it("lowers prices through the booking engine; clipped to days/hours; no overlap; ending restores prices; results", async () => {
    const B = await bookingOrg(["manager", "receptionist", "marketing"]);
    const mg = B.members.manager!.id, rc = B.members.receptionist!.id, mk = B.members.marketing!.id;
    const d = futureDate(23);
    const wd = Number((await admin`select extract(isodow from ${d}::date)::int as w`)[0]!.w);
    const create = (u: string, o: { kind?: string; pct?: number | null; price?: number | null; days?: number[]; start?: string; end?: string; res?: string[]; from?: string; to?: string } = {}) =>
      q<{ id: string }>(u, sql`select app.create_promotion(${B.orgId}::uuid, 'DEMO happy hour', ${o.kind ?? "percent"}, ${o.pct === undefined ? 2500 : o.pct}::int,
        ${o.price ?? null}::bigint, ${`{${(o.days ?? [wd]).join(",")}}`}::smallint[], ${o.start ?? "10:00"}::time, ${o.end ?? "18:00"}::time,
        ${o.from ?? d}::date, ${o.to ?? d}::date, ${`{${(o.res ?? [B.resources["PITCH-1"]!]).join(",")}}`}::uuid[], null) as id`);
    await expectSqlState(create(mk), "42501");                                         // marketing alone cannot change prices
    await expectSqlState(create(rc), "42501");
    const [p] = await create(mg);
    // two rules: 10:00–17:00 off-peak (10000 → 7500) and 17:00–18:00 peak (15000 → 11250)
    const rules = await admin`select start_time::text as s, end_time::text as e, price_per_slot_minor::int as p, priority, weekdays::int[] as w
      from app.pricing_rules where promotion_id = ${p!.id} order by start_time`;
    expect(rules.map((r) => [r.s, r.e, r.p, r.priority])).toEqual([["10:00:00", "17:00:00", 7500, 100], ["17:00:00", "18:00:00", 11250, 100]]);
    expect(rules[0]!.w).toEqual([wd]);
    // a second promotion on the same slot collides; a non-overlapping one fails with AW104
    await expectSqlState(create(mg, { start: "16:00", end: "20:00" }), "AW030");
    await expectSqlState(create(mg, { start: "02:00", end: "07:00" }), "AW104");
    await expectSqlState(create(mg, { from: "2020-01-01", to: "2020-01-02" }), "22023");

    const price = async (id: string) => Number((await admin`select price_total_minor from app.bookings where id = ${id}`)[0]!.price_total_minor);
    const b1 = await book(rc, { resource: B.resources["PITCH-1"]!, start: at(d, "09:00"), end: at(d, "11:00") });   // 2 normal + 2 promo slots
    expect(await price(b1)).toBe(2 * 10000 + 2 * 7500);
    const b2 = await book(rc, { resource: B.resources["PITCH-2"]!, start: at(d, "10:00"), end: at(d, "11:00") });   // other pitch: normal
    expect(await price(b2)).toBe(2 * 10000);
    const [r] = await q<{ bookings: number; slots: number; revenue_minor: string; discount_minor: string }>(mk, sql`select * from app.promotion_results(${B.orgId}::uuid)`);
    expect([r!.bookings, r!.slots, Number(r!.revenue_minor), Number(r!.discount_minor)]).toEqual([1, 2, 15000, 5000]);
    expect(await q(mk, sql`select id from app.promotions where id = ${p!.id}::uuid`)).toHaveLength(1);

    await expectSqlState(q(mg, sql`select app.end_promotion(${p!.id}::uuid, '')`), "AW024");
    await q(mg, sql`select app.end_promotion(${p!.id}::uuid, 'DEMO pitch maintenance')`);
    await expectSqlState(q(mg, sql`select app.end_promotion(${p!.id}::uuid, 'again')`), "AW020");
    const b3 = await book(rc, { resource: B.resources["PITCH-1"]!, start: at(d, "12:00"), end: at(d, "13:00") });
    expect(await price(b3)).toBe(2 * 10000);                                              // normal price is back
    expect(await price(b1)).toBe(35000);                                                  // earlier booking keeps its price
    // fixed price on two pitches; another org cannot target these pitches
    const [f] = await create(mg, { kind: "price", pct: null, price: 5000, res: [B.resources["PITCH-2"]!, B.resources["PITCH-3"]!], start: "08:00", end: "12:00" });
    expect((await admin`select count(*)::int as n from app.pricing_rules where promotion_id = ${f!.id} and price_per_slot_minor = 5000`)[0]!.n).toBe(2);
    const C = await bookingOrg(["manager"]);
    await expectSqlState(q(C.members.manager!.id, sql`select app.create_promotion(${C.orgId}::uuid, 'x', 'percent', 1000, null, '{1}'::smallint[], '10:00', '11:00',
      ${d}::date, ${d}::date, ${`{${B.resources["PITCH-1"]!}}`}::uuid[], null)`), "AW023");
  });
});

describe("campaigns", () => {
  it("consent-only audiences; one logged message per recipient; filled text; results; closing", async () => {
    const B = await bookingOrg(["manager", "receptionist", "marketing"]);
    const mk = B.members.marketing!.id, rc = B.members.receptionist!.id, mg = B.members.manager!.id;
    const month = Number((await admin`select extract(month from (now() at time zone 'Asia/Dubai'))::int as m`)[0]!.m);
    const dob = `1990-${String(month).padStart(2, "0")}-15`;
    const mkc = async (name: string, phone: string | null, email: string | null, consent: boolean, birth: string | null = null) =>
      (await admin`insert into app.customers (organization_id, full_name, phone, email, marketing_consent, consent_at, date_of_birth, created_by)
        values (${B.orgId}, ${name}, ${phone}, ${email}, ${consent}, ${consent ? new Date() : null}, ${birth}, ${mg}) returning id`)[0]!.id as string;
    const yes = await mkc("DEMO Yara Saleh", "+971500000000", "yara.demo@example.com", true, dob);   // phone used by fixture bookings
    const no = await mkc("DEMO No Consent", "+971501110000", null, false, dob);
    const mailOnly = await mkc("DEMO Mail Only", null, "mail.demo@example.com", true);
    const sizes = async (ch: string) => Object.fromEntries((await q<{ segment: string; customers: number }>(rc, sql`select * from app.segment_sizes(${B.orgId}::uuid, ${ch})`))
      .map((r) => [r.segment, r.customers]));
    expect(await sizes("whatsapp")).toMatchObject({ all: 1, birthdays: 1, new: 1, members: 0, lapsed: 0, regulars: 0 });
    expect(await sizes("email")).toMatchObject({ all: 2, birthdays: 1 });

    const [k] = await q<{ id: string }>(mk, sql`insert into app.campaigns (organization_id, name, channel, segment, body, created_by)
      values (${B.orgId}::uuid, 'DEMO Birthday treat', 'whatsapp', 'birthdays', 'Happy birthday {first_name}! From {venue}', ${mk}::uuid) returning id`);
    await expectSqlState(q(rc, sql`insert into app.campaigns (organization_id, name, channel, segment, body, created_by)
      values (${B.orgId}::uuid, 'x', 'whatsapp', 'all', 'hi there', ${rc}::uuid)`), "42501");
    await expectSqlState(q(rc, sql`select * from app.campaign_recipients(${k!.id}::uuid)`), "42501");   // names/numbers need marketing.manage
    const rec = await q<{ customer_id: string; message_id: string | null }>(mk, sql`select * from app.campaign_recipients(${k!.id}::uuid)`);
    expect(rec.map((r) => r.customer_id)).toEqual([yes]);                 // the non-consenting birthday is never listed
    await expectSqlState(q(mk, sql`select app.log_campaign_message(${k!.id}::uuid, ${no}::uuid)`), "AW105");
    await expectSqlState(q(mk, sql`select app.log_campaign_message(${k!.id}::uuid, ${mailOnly}::uuid)`), "AW105");
    const [m] = await q<{ id: string }>(mk, sql`select app.log_campaign_message(${k!.id}::uuid, ${yes}::uuid) as id`);
    const [msg] = await admin`select body, contact_phone, campaign_id, created_by from app.communications where id = ${m!.id}`;
    expect(msg!.body).toMatch(/^Happy birthday Yara! From /);
    expect([msg!.contact_phone, msg!.campaign_id, msg!.created_by]).toEqual(["+971500000000", k!.id, mk]);
    await expectSqlState(q(mk, sql`select app.log_campaign_message(${k!.id}::uuid, ${yes}::uuid)`), "23505");   // never twice

    // a booking by the recipient after the message counts as a result
    await book(rc, { resource: B.resources["PITCH-1"]!, start: at(futureDate(24), "10:00"), end: at(futureDate(24), "11:00") });
    const [r] = await q<{ messaged: number; booked: number; bookings_minor: string }>(rc, sql`select * from app.campaign_results(${B.orgId}::uuid) where campaign_id = ${k!.id}::uuid`);
    expect([r!.messaged, r!.booked, Number(r!.bookings_minor)]).toEqual([1, 1, 20000]);
    expect((await q<{ booked_after: boolean }>(mk, sql`select * from app.campaign_recipients(${k!.id}::uuid)`))[0]!.booked_after).toBe(true);

    // lapsed: a visit more than 30 days ago (back-dated with triggers off)
    const old = await book(rc, { resource: B.resources["PITCH-2"]!, start: at(futureDate(25), "10:00"), end: at(futureDate(25), "11:00") });
    await admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update app.booking_resource_allocations set period = tstzrange(now() - interval '40 days', now() - interval '40 days' + interval '1 hour') where booking_id = ${old}`;
      await tx`update app.bookings set period = tstzrange(now() - interval '40 days', now() - interval '40 days' + interval '1 hour'), status = 'completed' where id = ${old}`;
    });
    expect((await sizes("whatsapp")).lapsed).toBe(1);

    await expectSqlState(q(mk, sql`select app.close_campaign(${k!.id}::uuid, 'paused')`), "22023");
    await q(mk, sql`select app.close_campaign(${k!.id}::uuid, 'completed')`);
    await expectSqlState(q(mk, sql`select app.log_campaign_message(${k!.id}::uuid, ${yes}::uuid)`), "AW020");
  });
});

describe("automations", () => {
  it("due queue per rule; consent only for marketing kinds; logged or skipped once; reception can work it; marketing only edits rules", async () => {
    const B = await bookingOrg(["manager", "receptionist", "marketing", "operations"]);
    const mk = B.members.marketing!.id, rc = B.members.receptionist!.id, op = B.members.operations!.id, mg = B.members.manager!.id;
    const today = String((await admin`select (now() at time zone 'Asia/Dubai')::date::text as d`)[0]!.d);
    const md = today.slice(5);
    const mkc = async (name: string, phone: string, consent: boolean, dob: string | null = null) =>
      (await admin`insert into app.customers (organization_id, full_name, phone, marketing_consent, consent_at, date_of_birth, created_by)
        values (${B.orgId}, ${name}, ${phone}, ${consent}, ${consent ? new Date() : null}, ${dob}, ${mg}) returning id`)[0]!.id as string;
    const fan = await mkc("DEMO Omar Fan", "+971500000000", true, `1995-${md}`);     // the fixture booking phone; birthday today
    const quiet = await mkc("DEMO Quiet Nour", "+971502220000", false, `1990-${md}`); // no consent ⇒ no birthday message
    const plan = (await admin`insert into app.membership_plans (organization_id, name_en) values (${B.orgId}, 'DEMO Gold') returning id`)[0]!.id as string;
    await admin`insert into app.memberships (organization_id, customer_id, plan_id, card_number, starts_on, ends_on)
      values (${B.orgId}, ${quiet}, ${plan}, 'M-AUTO0001', ${today}::date - 25, ${today}::date + 3)`;
    // one booking starting in 2 h (reminder), one that ended 2 h ago (thank-you)
    const shift = async (id: string, from: string, status: string | null) => admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update app.booking_resource_allocations set period = tstzrange(now() + ${from}::interval, now() + ${from}::interval + interval '1 hour') where booking_id = ${id}`;
      await tx`update app.bookings set period = tstzrange(now() + ${from}::interval, now() + ${from}::interval + interval '1 hour') ${status ? tx`, status = ${status}` : tx``} where id = ${id}`;
    });
    const soon = await book(rc, { resource: B.resources["PITCH-1"]!, start: at(futureDate(26), "10:00"), end: at(futureDate(26), "11:00") });
    const past = await book(rc, { resource: B.resources["PITCH-2"]!, start: at(futureDate(26), "10:00"), end: at(futureDate(26), "11:00") });
    await shift(soon, "2 hours", null);
    await shift(past, "-3 hours", "completed");

    const rule = (u: string, kind: string, body: string) => q(u, sql`insert into app.automation_rules (organization_id, kind, body, updated_by)
      values (${B.orgId}::uuid, ${kind}, ${body}, ${u}::uuid)`);
    await expectSqlState(rule(rc, "booking_reminder", "x x"), "42501");
    for (const [k, body] of [["booking_reminder", "Hi {first_name}, see you {date} at {time} on {pitch} ({reference})."], ["thank_you", "Thanks {first_name}!"],
      ["membership_expiring", "{first_name}, your membership ends {ends_on}."], ["win_back", "We miss you {first_name}"], ["birthday", "Happy birthday {first_name}!"]] as const) {
      await rule(mk, k, body);
    }
    await expectSqlState(q(op, sql`select * from app.automation_queue(${B.orgId}::uuid)`), "42501");
    const queue = await q<{ automation_key: string; kind: string; body: string; phone: string }>(rc, sql`select * from app.automation_queue(${B.orgId}::uuid)`);
    expect(queue.map((x) => x.kind).sort()).toEqual(["birthday", "booking_reminder", "membership_expiring", "thank_you"]);
    const remind = queue.find((x) => x.kind === "booking_reminder")!;
    expect(remind.body).toMatch(/^Hi Omar, see you \d{2} \w{3} at \d{2}:\d{2} on DEMO PITCH-1 \(BK-/);
    expect(queue.find((x) => x.kind === "membership_expiring")!.phone).toBe("+971502220000");   // service message without consent
    const [counts] = await q<{ due: number }>(mk, sql`select * from app.automation_counts(${B.orgId}::uuid) where kind = 'birthday'`);
    expect(counts!.due).toBe(1);

    const [m] = await q<{ id: string }>(rc, sql`select app.log_automation_message(${B.orgId}::uuid, ${remind.automation_key}) as id`);
    expect((await admin`select automation_key, customer_id from app.communications where id = ${m!.id}`)[0]).toMatchObject({ automation_key: remind.automation_key, customer_id: fan });
    await expectSqlState(q(rc, sql`select app.log_automation_message(${B.orgId}::uuid, ${remind.automation_key})`), "23505");
    const bday = queue.find((x) => x.kind === "birthday")!.automation_key;
    await q(mk, sql`select app.skip_automation_message(${B.orgId}::uuid, ${bday})`);
    await expectSqlState(q(mk, sql`select app.log_automation_message(${B.orgId}::uuid, ${bday})`), "AW106");
    expect((await q(rc, sql`select * from app.automation_queue(${B.orgId}::uuid)`)).map((x) => x.kind).sort()).toEqual(["membership_expiring", "thank_you"]);
    // disabling a rule removes its items
    await q(mk, sql`update app.automation_rules set enabled = false, updated_by = ${mk}::uuid where organization_id = ${B.orgId}::uuid and kind = 'thank_you'`);
    expect((await q(rc, sql`select * from app.automation_queue(${B.orgId}::uuid)`)).map((x) => x.kind)).toEqual(["membership_expiring"]);
  });
});

describe("retention", () => {
  it("groups, repeat rate and cohorts from visits; lists need customer access", async () => {
    const B = await bookingOrg(["manager", "receptionist", "marketing", "operations", "auditor"]);
    const rc = B.members.receptionist!.id, mg = B.members.manager!.id;
    const mkc = async (name: string, phone: string) => (await admin`insert into app.customers (organization_id, full_name, phone, created_by)
      values (${B.orgId}, ${name}, ${phone}, ${mg}) returning id`)[0]!.id as string;
    const reg = await mkc("DEMO Regular Rami", "+971500000000");    // fixture booking phone
    await mkc("DEMO Never Nadia", "+971503330000");
    // three past visits for Rami: 60, 40 and 20 days ago ⇒ at risk (last visit 14–30 days ago)
    for (const [i, ago] of [[0, 60], [1, 40], [2, 20]] as const) {
      const id = await book(rc, { resource: B.resources[["PITCH-1", "PITCH-2", "PITCH-3"][i]!]!, start: at(futureDate(27), "10:00"), end: at(futureDate(27), "11:00") });
      await admin.begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        const p = tx`tstzrange(now() - ${`${ago} days`}::interval, now() - ${`${ago} days`}::interval + interval '1 hour')`;
        await tx`update app.booking_resource_allocations set period = ${p} where booking_id = ${id}`;
        await tx`update app.bookings set period = ${p}, status = 'completed' where id = ${id}`;
      });
    }
    const [s] = await q<Record<string, number>>(B.members.auditor!.id, sql`select * from app.retention_summary(${B.orgId}::uuid)`);
    expect(s).toMatchObject({ customers: 2, visited: 1, active: 0, at_risk: 1, lapsed: 0, never: 1, repeaters: 1 });
    // the "at risk" campaign audience matches the retention group (consent required)
    expect((await q<{ segment: string; customers: number }>(mg, sql`select * from app.segment_sizes(${B.orgId}::uuid, 'whatsapp')`)).find((x) => x.segment === "at_risk")!.customers).toBe(0);
    await admin`update app.customers set marketing_consent = true, consent_at = now() where id = ${reg}`;
    expect((await q<{ segment: string; customers: number }>(mg, sql`select * from app.segment_sizes(${B.orgId}::uuid, 'whatsapp')`)).find((x) => x.segment === "at_risk")!.customers).toBe(1);
    const cohorts = await q<{ size: number }>(mg, sql`select * from app.retention_cohorts(${B.orgId}::uuid)`);
    expect(cohorts.reduce((a, c) => a + c.size, 0)).toBe(1);
    const risk = await q<{ customer_id: string; visits_total: number }>(rc, sql`select * from app.retention_customers(${B.orgId}::uuid, 'at_risk')`);
    expect(risk.map((r) => [r.customer_id, r.visits_total])).toEqual([[reg, 3]]);
    await expectSqlState(q(B.members.operations!.id, sql`select * from app.retention_summary(${B.orgId}::uuid)`), "42501");
    await expectSqlState(q(B.members.marketing!.id, sql`select * from app.retention_customers(${B.orgId}::uuid, 'bogus')`), "22023");
    expect(await q(B.members.marketing!.id, sql`select * from app.retention_customers(${B.orgId}::uuid, 'never')`)).toHaveLength(1);
  });
});
