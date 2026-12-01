/** D-058: affiliates & commissions (migrations 2300+). */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { at, book, bookingOrg, futureDate } from "./booking-fixtures";
import { admin, expectSqlState, orgWithRoles, sqlAs } from "./helpers";

let O: Awaited<ReturnType<typeof orgWithRoles>>;
let O2: Awaited<ReturnType<typeof orgWithRoles>>;
let owner: string, mkt: string, recep: string, ops: string, acct: string;
const q = <T extends Record<string, unknown> = Record<string, unknown>>(u: string, s: ReturnType<typeof sql>) => sqlAs<T>(u, "aal2", s);

beforeAll(async () => {
  O = await orgWithRoles(["marketing", "receptionist", "operations", "accountant"], "aff");
  O2 = await orgWithRoles([], "aff2");
  owner = O.owner.id; mkt = O.members.marketing!.id; recep = O.members.receptionist!.id; ops = O.members.operations!.id; acct = O.members.accountant!.id;
});

describe("affiliate directory", () => {
  it("marketing adds and edits; reception reads only; operations sees nothing; names are unique; other orgs are isolated", async () => {
    const add = (u: string, name: string, org = O.orgId) => q(u, sql`insert into app.affiliates (organization_id, display_name, category, phone, created_by)
      values (${org}::uuid, ${name}, 'coach', '+971501234567', ${u}::uuid) returning id`);
    const [a] = await add(mkt, "DEMO Coach Karim");
    await expectSqlState(add(mkt, "demo coach karim "), "23505");
    await expectSqlState(add(recep, "DEMO Reception Try"), "42501");
    await expectSqlState(add(mkt, "DEMO Other Org", O2.orgId), "42501");
    expect(await q(recep, sql`select id from app.affiliates where id = ${a!.id as string}::uuid`)).toHaveLength(1);
    expect(await q(ops, sql`select id from app.affiliates where id = ${a!.id as string}::uuid`)).toHaveLength(0);
    expect(await q(O2.owner.id, sql`select id from app.affiliates where id = ${a!.id as string}::uuid`)).toHaveLength(0);
    const upd = await q(mkt, sql`update app.affiliates set status = 'suspended' where id = ${a!.id as string}::uuid returning status`);
    expect(upd[0]!.status).toBe("suspended");
    expect(await q(recep, sql`update app.affiliates set status = 'active' where id = ${a!.id as string}::uuid returning id`)).toHaveLength(0);
    await expectSqlState(q(mkt, sql`update app.affiliates set status = 'gone' where id = ${a!.id as string}::uuid`), "23514");
    const [audit] = await admin`select count(*)::int as n from app.audit_logs where entity_id = ${a!.id as string}`;
    expect(audit!.n).toBeGreaterThanOrEqual(2);
    void owner;
  });
});

describe("commission rules", () => {
  const save = (u: string, rule: string | null, o: { scope?: string; affiliate?: string | null; category?: string | null; kind?: string; rate?: number | null;
    amount?: number | null; cap?: number | null; minBase?: number | null; from: string; name?: string }) =>
    q<{ id: string }>(u, sql`select app.save_commission_rule(${O.orgId}::uuid, ${rule}::uuid, ${o.name ?? null}, ${o.scope ?? null}, ${o.affiliate ?? null}::uuid,
      ${o.category ?? null}, ${o.kind ?? "percentage"}, ${o.rate ?? null}::int, ${o.amount ?? null}::bigint, 'every_booking', ${o.cap ?? null}::bigint,
      ${o.minBase ?? null}::bigint, ${o.from}::date, null) as id`);
  const preview = async (aff: string, gross: number) =>
    (await q<{ base_minor: string; amount_minor: string }>(acct, sql`select * from app.preview_commission(${aff}::uuid, ${gross}::bigint)`))[0];

  it("precedence affiliate > category > global; versions are immutable and dated; VAT-exclusive base rounds half-up", async () => {
    const [aff] = await q(mkt, sql`insert into app.affiliates (organization_id, display_name, category, created_by)
      values (${O.orgId}::uuid, 'DEMO Hotel Rules', 'hotel', ${mkt}::uuid) returning id`);
    const A = aff!.id as string;
    await expectSqlState(save(mkt, null, { name: "DEMO no perm", scope: "global", rate: 500, from: "2026-01-01" }), "42501");
    const [g] = await save(acct, null, { name: "DEMO Global 5%", scope: "global", rate: 500, from: "2026-01-01" });
    expect(await preview(A, 31500)).toMatchObject({ base_minor: "30000", amount_minor: "1500" }); // 315.00 incl. 5% VAT → 300 → 15
    expect((await preview(A, 10000))!.amount_minor).toBe("476"); // 100 incl VAT → 95.24 → 4.762 → 4.76
    await save(acct, null, { name: "DEMO Hotels 8%", scope: "category", category: "hotel", rate: 800, from: "2026-01-01" });
    expect((await preview(A, 31500))!.amount_minor).toBe("2400");
    const [own] = await save(acct, null, { name: "DEMO Hotel flat", scope: "affiliate", affiliate: A, kind: "fixed", amount: 2500, minBase: 20000, from: "2026-01-01" });
    expect((await preview(A, 31500))!.amount_minor).toBe("2500");
    expect((await preview(A, 10000))!.amount_minor).toBe("0"); // below the minimum base
    await q(acct, sql`select app.set_commission_rule_active(${own!.id}::uuid, false)`);
    expect((await preview(A, 31500))!.amount_minor).toBe("2400");
    // a new version of the global rule; a future-dated version does not apply yet; no back-dating before the latest version
    await save(acct, g!.id, { rate: 1000, cap: 2000, from: "2099-01-01" });
    await expectSqlState(save(acct, g!.id, { rate: 700, from: "2050-01-01" }), "AW090");
    const [v] = await admin`select id from app.commission_rule_versions where rule_id = ${g!.id} and version = 1`;
    await expectSqlState(admin`update app.commission_rule_versions set rate_bps = 900 where id = ${v!.id as string}`, "AW070");
    await expectSqlState(save(acct, null, { name: "DEMO bad", scope: "global", kind: "percentage", rate: null, amount: 100, from: "2026-01-01" }), "23514");
    expect(await q(ops, sql`select id from app.commission_rules where organization_id = ${O.orgId}::uuid`)).toHaveLength(0);
    expect(await q(O2.owner.id, sql`select * from app.preview_commission(${A}::uuid, 31500)`).catch((e: { cause?: { code?: string } }) => e.cause?.code)).toBe("42501");
  });
});

describe("referral codes and booking referrals", () => {
  it("codes are upper-cased and unique; only active codes of active affiliates record; one referral per booking; removal needs a reason", async () => {
    const B = await bookingOrg(["manager", "receptionist", "marketing", "operations"]);
    const mk = B.members.marketing!.id, rc = B.members.receptionist!.id, mg = B.members.manager!.id, op = B.members.operations!.id;
    const [aff] = await q(mk, sql`insert into app.affiliates (organization_id, display_name, category, created_by)
      values (${B.orgId}::uuid, 'DEMO Ref Coach', 'coach', ${mk}::uuid) returning id`);
    const addCode = (u: string, c: string) => q(u, sql`insert into app.affiliate_links (organization_id, affiliate_id, code, created_by)
      values (${B.orgId}::uuid, ${aff!.id as string}::uuid, ${c}, ${u}::uuid) returning id, code`);
    const [link] = await addCode(mk, " karim10 ");
    expect(link!.code).toBe("KARIM10");
    await expectSqlState(addCode(mk, "KARIM10"), "23505");
    await expectSqlState(addCode(rc, "RECEP1"), "42501");
    await expectSqlState(addCode(mk, "x"), "23514");
    const d = futureDate(18);
    const b1 = await book(rc, { resource: B.resources["PITCH-1"]!, start: at(d, "18:00"), end: at(d, "19:00") });
    const b2 = await book(rc, { resource: B.resources["PITCH-2"]!, start: at(d, "18:00"), end: at(d, "19:00") });
    const ref = async (id: string) => String((await admin`select reference from app.bookings where id = ${id}`)[0]!.reference);
    const rec = (u: string, r: string, c: string) => q<{ id: string }>(u, sql`select app.record_booking_referral(${B.orgId}::uuid, ${r}, ${c}, null) as id`);
    const [r1] = await rec(rc, (await ref(b1)).toLowerCase(), "karim10");
    await expectSqlState(rec(rc, await ref(b1), "KARIM10"), "23505");          // one per booking
    await expectSqlState(rec(rc, await ref(b2), "NOPE99"), "AW092");           // unknown code
    await expectSqlState(rec(op, await ref(b2), "KARIM10"), "42501");          // operations may not record
    await expectSqlState(rec(rc, "BK-000000-AAAAA", "KARIM10"), "AW023");
    await q(mk, sql`update app.affiliate_links set active = false where id = ${link!.id as string}::uuid`);
    await expectSqlState(rec(rc, await ref(b2), "KARIM10"), "AW092");           // inactive code
    await q(mk, sql`update app.affiliate_links set active = true where id = ${link!.id as string}::uuid`);
    await q(mk, sql`update app.affiliates set status = 'suspended' where id = ${aff!.id as string}::uuid`);
    await expectSqlState(rec(rc, await ref(b2), "KARIM10"), "AW092");           // suspended affiliate
    await q(mk, sql`update app.affiliates set status = 'active' where id = ${aff!.id as string}::uuid`);
    await admin`select set_config('app.audit_reason', 'test', false)`;
    await q(mg, sql`select app.cancel_booking(${b2}::uuid, 'DEMO customer cancelled') as id`).catch(async () => {
      await admin`update app.bookings set status = 'cancelled', cancelled_at = now(), cancelled_by = ${mg}::uuid, cancellation_reason = 'DEMO test' where id = ${b2}`;
    });
    await expectSqlState(rec(rc, await ref(b2), "KARIM10"), "AW091");           // cancelled booking
    await expectSqlState(q(mg, sql`select app.remove_booking_referral(${r1!.id}::uuid, '')`), "AW024");
    await expectSqlState(q(rc, sql`select app.remove_booking_referral(${r1!.id}::uuid, 'DEMO wrong code')`), "42501");
    await q(mg, sql`select app.remove_booking_referral(${r1!.id}::uuid, 'DEMO wrong code')`);
    expect(await admin`select id from app.booking_referrals where id = ${r1!.id}`).toHaveLength(0);
    const [r1b] = await rec(rc, await ref(b1), "KARIM10");
    expect(await q(op, sql`select id from app.booking_referrals where id = ${r1b!.id}::uuid`)).toHaveLength(0);
    expect(await q(mg, sql`select id from app.booking_referrals where id = ${r1b!.id}::uuid`)).toHaveLength(1);
  });
});

describe("commission ledger", () => {
  it("accrues once when a referred booking is played, at the rule in force; approve / reject / adjust; locked once approved", async () => {
    const B = await bookingOrg(["manager", "receptionist", "marketing", "accountant"]);
    const mk = B.members.marketing!.id, rc = B.members.receptionist!.id, mg = B.members.manager!.id, ac = B.members.accountant!.id;
    const [aff] = await q(mk, sql`insert into app.affiliates (organization_id, display_name, category, created_by)
      values (${B.orgId}::uuid, 'DEMO Ledger Coach', 'coach', ${mk}::uuid) returning id`);
    await q(mk, sql`insert into app.affiliate_links (organization_id, affiliate_id, code, created_by) values (${B.orgId}::uuid, ${aff!.id as string}::uuid, 'LEDGER1', ${mk}::uuid)`);
    await q(ac, sql`select app.save_commission_rule(${B.orgId}::uuid, null, 'DEMO 5%', 'global', null, null, 'percentage', 500, null, 'every_booking', null, null, '2026-01-01', null)`);
    const d = futureDate(19);
    const mkBooking = async (res: string, from: string) => {
      const id = await book(rc, { resource: B.resources[res]!, start: at(d, from), end: at(d, `${String(Number(from.slice(0, 2)) + 1).padStart(2, "0")}:00`) });
      const ref = String((await admin`select reference from app.bookings where id = ${id}`)[0]!.reference);
      return { id, ref };
    };
    const refer = (r: string) => q(rc, sql`select app.record_booking_referral(${B.orgId}::uuid, ${r}, 'LEDGER1', null)`);
    const play = (id: string) => admin`update app.bookings set status = 'completed' where id = ${id}`;
    const comm = async (bid: string) => (await admin`select * from app.commission_ledger where booking_id = ${bid} order by created_at`);

    // referral first, then played → commission (peak 2 slots × 150 = 300 incl. VAT → 285.71 → 14.29)
    const b1 = await mkBooking("PITCH-1", "18:00");
    await refer(b1.ref);
    expect(await comm(b1.id)).toHaveLength(0);
    await play(b1.id);
    const [c1] = await comm(b1.id);
    expect(c1).toMatchObject({ status: "pending", amount_minor: "1429", base_minor: "28571" });
    await admin`update app.bookings set status = 'completed' where id = ${b1.id}`; // re-trigger: no duplicate
    expect(await comm(b1.id)).toHaveLength(1);
    // played first, referral recorded afterwards → commission too
    const b2 = await mkBooking("PITCH-2", "18:00");
    await play(b2.id);
    await refer(b2.ref);
    expect(await comm(b2.id)).toHaveLength(1);
    // no referral → nothing
    const b3 = await mkBooking("PITCH-3", "18:00");
    await play(b3.id);
    expect(await comm(b3.id)).toHaveLength(0);

    // immutability and permissions
    await expectSqlState(admin`update app.commissions set amount_minor = 1 where id = ${c1!.id as string}`, "AW070");
    await expectSqlState(admin`delete from app.commissions where id = ${c1!.id as string}`, "AW070");
    await expectSqlState(q(rc, sql`select app.decide_commission(${c1!.id as string}::uuid, true, null)`), "42501");
    // adjust (never below zero), approve, then locked for referral removal
    await q(ac, sql`select app.adjust_commission(${c1!.id as string}::uuid, -429, 'DEMO discount given')`);
    await expectSqlState(q(ac, sql`select app.adjust_commission(${c1!.id as string}::uuid, -5000, 'DEMO too much')`), "AW073");
    expect((await comm(b1.id))[0]!.effective_minor).toBe("1000");
    await q(ac, sql`select app.decide_commission(${c1!.id as string}::uuid, true, null)`);
    await expectSqlState(q(ac, sql`select app.decide_commission(${c1!.id as string}::uuid, true, null)`), "AW020");
    const [ref1] = await admin`select id from app.booking_referrals where booking_id = ${b1.id}`;
    await expectSqlState(q(mg, sql`select app.remove_booking_referral(${ref1!.id as string}::uuid, 'DEMO wrong')`), "AW093");
    // removing a referral with a pending commission rejects that commission
    const [ref2] = await admin`select id from app.booking_referrals where booking_id = ${b2.id}`;
    await q(mg, sql`select app.remove_booking_referral(${ref2!.id as string}::uuid, 'DEMO wrong code')`);
    expect((await comm(b2.id))[0]).toMatchObject({ status: "rejected" });
    // bulk approve ignores other orgs' ids; reject needs a reason
    const b4 = await mkBooking("OUTDOOR-5", "10:00");
    await refer(b4.ref); await play(b4.id);
    const [c4] = await comm(b4.id);
    await expectSqlState(q(ac, sql`select app.decide_commission(${c4!.id as string}::uuid, false, '')`), "AW024");
    const [n] = await q<{ n: number }>(ac, sql`select app.approve_commissions(${B.orgId}::uuid, ${`{${c4!.id as string}}`}::uuid[]) as n`);
    expect(n!.n).toBe(1);
    expect(await q(O2.owner.id, sql`select id from app.commissions where id = ${c4!.id as string}::uuid`)).toHaveLength(0);
    const exp = await q(rc, sql`select * from app.expected_commissions(${B.orgId}::uuid)`);
    expect(exp).toHaveLength(0);
  });
});

describe("affiliate payouts", () => {
  it("bundles approved commissions; two different approvers; paid once; minimum rolls over; cancel releases", async () => {
    const B = await bookingOrg(["manager", "receptionist", "marketing", "accountant"]);
    const mk = B.members.marketing!.id, rc = B.members.receptionist!.id, mg = B.members.manager!.id, ac = B.members.accountant!.id, ow = B.owner.id;
    const [aff] = await q(mk, sql`insert into app.affiliates (organization_id, display_name, category, created_by)
      values (${B.orgId}::uuid, 'DEMO Payout Coach', 'coach', ${mk}::uuid) returning id`);
    const A = aff!.id as string;
    await q(mk, sql`insert into app.affiliate_links (organization_id, affiliate_id, code, created_by) values (${B.orgId}::uuid, ${A}::uuid, 'PAYME', ${mk}::uuid)`);
    await q(ac, sql`select app.save_commission_rule(${B.orgId}::uuid, null, 'DEMO 10%', 'global', null, null, 'percentage', 1000, null, 'every_booking', null, null, '2026-01-01', null)`);
    const d = futureDate(20);
    const ids: string[] = [];
    for (const [res, h] of [["PITCH-1", "18"], ["PITCH-2", "18"], ["PITCH-3", "18"]] as const) {
      const id = await book(rc, { resource: B.resources[res]!, start: at(d, `${h}:00`), end: at(d, `${Number(h) + 1}:00`) });
      const ref = String((await admin`select reference from app.bookings where id = ${id}`)[0]!.reference);
      await q(rc, sql`select app.record_booking_referral(${B.orgId}::uuid, ${ref}, 'PAYME', null)`);
      await admin`update app.bookings set status = 'completed' where id = ${id}`;
      ids.push(String((await admin`select id from app.commissions where booking_id = ${id}`)[0]!.id));
    }
    // each: 300 incl VAT → 285.71 → 10% = 28.57; total of 3 = 85.71 < AED 100 minimum
    const today = String((await admin`select (now() at time zone 'Asia/Dubai')::date::text as d`)[0]!.d);
    // Test bookings lie in the future; real commissions are earned on a played (past) booking. Back-date them.
    const backdate = (cs: string[]) => admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update app.commissions set earned_on = ${today}::date where id = any(${cs}::uuid[])`;
    });
    await backdate(ids);
    await expectSqlState(q(ac, sql`select app.create_affiliate_payout(${B.orgId}::uuid, ${A}::uuid, ${today}::date)`), "AW094"); // nothing approved
    await q(ac, sql`select app.approve_commissions(${B.orgId}::uuid, ${`{${ids.join(",")}}`}::uuid[])`);
    await expectSqlState(q(ac, sql`select app.create_affiliate_payout(${B.orgId}::uuid, ${A}::uuid, ${today}::date)`), "AW095"); // below minimum
    expect((await q<{ id: number }>(ac, sql`select app.prepare_monthly_payouts(${B.orgId}::uuid, ${today}::date) as id`))[0]!.id).toBe(0);
    await expectSqlState(q(rc, sql`select app.set_min_payout(${B.orgId}::uuid, 5000)`), "42501");
    await q(ow, sql`select app.set_min_payout(${B.orgId}::uuid, 5000)`);
    await expectSqlState(q(rc, sql`select app.create_affiliate_payout(${B.orgId}::uuid, ${A}::uuid, ${today}::date)`), "42501");
    const [p] = await q<{ id: string }>(ac, sql`select app.create_affiliate_payout(${B.orgId}::uuid, ${A}::uuid, ${today}::date) as id`);
    const pay = await admin`select number, total_minor, status from app.affiliate_payouts where id = ${p!.id}`;
    expect(pay[0]).toMatchObject({ total_minor: "8571", status: "draft" });
    expect(String(pay[0]!.number)).toMatch(/^PAY-\d{4}-00001$/);
    // never twice: no second payout with the same commissions; commissions in a payout are frozen
    await expectSqlState(q(ac, sql`select app.create_affiliate_payout(${B.orgId}::uuid, ${A}::uuid, ${today}::date)`), "AW094");
    await expectSqlState(q(ac, sql`select app.adjust_commission(${ids[0]!}::uuid, -100, 'DEMO late change')`), "AW097");
    await expectSqlState(q(ac, sql`select app.decide_commission(${ids[0]!}::uuid, false, 'DEMO late change')`), "AW097");
    await expectSqlState(admin`insert into app.affiliate_payout_items (organization_id, payout_id, commission_id, amount_minor)
      select organization_id, id, ${ids[0]!}::uuid, 1 from app.affiliate_payouts where id = ${p!.id}`, "23505");
    // two different approvers; cannot pay before both
    await expectSqlState(q(ac, sql`select app.mark_affiliate_payout_paid(${p!.id}::uuid, 'bank_transfer', 'X', ${today}::date)`), "AW020");
    expect((await q<{ id: string }>(ac, sql`select app.approve_affiliate_payout(${p!.id}::uuid) as id`))[0]!.id).toBe("first");
    await expectSqlState(q(ac, sql`select app.approve_affiliate_payout(${p!.id}::uuid)`), "AW096");
    await expectSqlState(q(mk, sql`select app.approve_affiliate_payout(${p!.id}::uuid)`), "42501");
    expect((await q<{ id: string }>(mg, sql`select app.approve_affiliate_payout(${p!.id}::uuid) as id`))[0]!.id).toBe("approved");
    await q(ow, sql`select app.mark_affiliate_payout_paid(${p!.id}::uuid, 'bank_transfer', 'DEMO-TRF-1', ${today}::date)`);
    expect((await admin`select count(*)::int as n from app.commissions where id = any(${ids}::uuid[]) and status = 'paid'`)[0]!.n).toBe(3);
    await expectSqlState(q(ac, sql`select app.cancel_affiliate_payout(${p!.id}::uuid, 'DEMO too late')`), "AW020");
    await expectSqlState(admin`update app.affiliate_payouts set total_minor = 1 where id = ${p!.id}`, "AW070");

    // cancel releases the commissions for a new payout
    const id4 = await book(rc, { resource: B.resources["PITCH-1"]!, start: at(d, "20:00"), end: at(d, "22:00") });
    const ref4 = String((await admin`select reference from app.bookings where id = ${id4}`)[0]!.reference);
    await q(rc, sql`select app.record_booking_referral(${B.orgId}::uuid, ${ref4}, 'PAYME', null)`);
    await admin`update app.bookings set status = 'completed' where id = ${id4}`;
    const c4 = String((await admin`select id from app.commissions where booking_id = ${id4}`)[0]!.id);
    await backdate([c4]);
    await q(ac, sql`select app.decide_commission(${c4}::uuid, true, null)`);
    const [p2] = await q<{ id: string }>(ac, sql`select app.create_affiliate_payout(${B.orgId}::uuid, ${A}::uuid, ${today}::date) as id`);
    await expectSqlState(q(ac, sql`select app.cancel_affiliate_payout(${p2!.id}::uuid, '')`), "AW024");
    await q(ac, sql`select app.cancel_affiliate_payout(${p2!.id}::uuid, 'DEMO wrong month')`);
    const [p3] = await q<{ id: string }>(ac, sql`select app.create_affiliate_payout(${B.orgId}::uuid, ${A}::uuid, ${today}::date) as id`);
    expect(String((await admin`select number from app.affiliate_payouts where id = ${p3!.id}`)[0]!.number)).toMatch(/-00003$/);
    expect(await q(O2.owner.id, sql`select id from app.affiliate_payouts where id = ${p3!.id}::uuid`)).toHaveLength(0);
  });
});

describe("partners, offers and voucher redemptions", () => {
  it("marketing manages partners/offers; reception redeems once per code; limits, validity and voiding", async () => {
    const B = await bookingOrg(["manager", "receptionist", "marketing", "operations"]);
    const mk = B.members.marketing!.id, rc = B.members.receptionist!.id, mg = B.members.manager!.id, op = B.members.operations!.id;
    const addPartner = (u: string, name: string) => q<{ id: string }>(u, sql`insert into app.partners (organization_id, name, kind, created_by)
      values (${B.orgId}::uuid, ${name}, 'voucher_program', ${u}::uuid) returning id`);
    const [pt] = await addPartner(mk, "DEMO Voucher App");
    await expectSqlState(addPartner(mk, "demo voucher app"), "23505");
    await expectSqlState(addPartner(rc, "DEMO Reception Partner"), "42501");
    const offer = (o: { type: string; pct?: number | null; val?: number | null; pays?: number | null; code?: boolean; max?: number | null; from?: string | null; to?: string | null }) =>
      q<{ id: string }>(mk, sql`insert into app.partner_offers (organization_id, partner_id, title_en, offer_type, percent_bps, value_minor, partner_pays_minor,
        requires_code, max_redemptions, valid_from, valid_to, created_by)
        values (${B.orgId}::uuid, ${pt!.id}::uuid, ${`DEMO ${o.type}`}, ${o.type}, ${o.pct ?? null}::int, ${o.val ?? null}::bigint, ${o.pays ?? null}::bigint,
                ${o.code ?? true}, ${o.max ?? null}::int, ${o.from ?? null}::date, ${o.to ?? null}::date, ${mk}::uuid) returning id`);
    await expectSqlState(offer({ type: "percent_discount" }), "23514"); // percent needs a rate
    const [pct] = await offer({ type: "percent_discount", pct: 2000, pays: 2500, max: 2 });
    const [two] = await offer({ type: "two_for_one", code: false });
    const [old] = await offer({ type: "fixed_discount", val: 1000, from: "2020-01-01", to: "2020-12-31" });
    const d = futureDate(21);
    const bid = await book(rc, { resource: B.resources["PITCH-1"]!, start: at(d, "18:00"), end: at(d, "19:00") });
    const ref = String((await admin`select reference from app.bookings where id = ${bid}`)[0]!.reference);
    const redeem = (u: string, offerId: string, code: string | null, bref: string | null, disc: number | null = null) =>
      q<{ id: string }>(u, sql`select app.redeem_partner_voucher(${B.orgId}::uuid, ${offerId}::uuid, ${code}, ${bref}, 'DEMO Guest', null, ${disc}::bigint, null) as id`);
    const [r1] = await redeem(rc, pct!.id, " ent-1234 ", ref);
    const row = (await admin`select voucher_code, discount_minor, receivable_minor, is_demo from app.voucher_redemptions where id = ${r1!.id}`)[0]!;
    expect(row).toMatchObject({ voucher_code: "ENT-1234", discount_minor: "6000", receivable_minor: "2500" }); // 20% of AED 300
    await expectSqlState(redeem(rc, pct!.id, "ENT-1234", null), "AW099");      // same code twice
    await expectSqlState(redeem(rc, pct!.id, null, null), "22023");            // code required
    await redeem(rc, pct!.id, "ENT-5678", null, 0);
    await expectSqlState(redeem(rc, pct!.id, "ENT-9999", null), "AW051");      // max 2 redemptions
    await expectSqlState(redeem(rc, old!.id, "OLD-1", null), "AW098");         // outside validity
    await expectSqlState(redeem(op, two!.id, null, null), "42501");            // operations cannot redeem
    const [r3] = await redeem(rc, two!.id, null, ref, 30000);                  // 2-for-1: staff enter the value given
    expect((await admin`select discount_minor from app.voucher_redemptions where id = ${r3!.id}`)[0]!.discount_minor).toBe("30000");
    await expectSqlState(redeem(rc, two!.id, null, ref, 30001), "AW073");      // more than the booking
    // void: reason required, manage only, once; then the code can be used again
    await expectSqlState(q(rc, sql`select app.void_voucher_redemption(${r1!.id}::uuid, 'DEMO mistake')`), "42501");
    await expectSqlState(q(mg, sql`select app.void_voucher_redemption(${r1!.id}::uuid, '')`), "AW024");
    await q(mg, sql`select app.void_voucher_redemption(${r1!.id}::uuid, 'DEMO wrong offer')`);
    await expectSqlState(q(mg, sql`select app.void_voucher_redemption(${r1!.id}::uuid, 'DEMO again')`), "AW020");
    await expectSqlState(admin`update app.voucher_redemptions set discount_minor = 1 where id = ${r3!.id}`, "AW070");
    await expectSqlState(admin`delete from app.voucher_redemptions where id = ${r3!.id}`, "AW070");
    // a paused partner's offers cannot be redeemed
    await q(mk, sql`update app.partners set status = 'paused' where id = ${pt!.id}::uuid`);
    await expectSqlState(redeem(rc, two!.id, null, null), "AW098");
    // isolation
    expect(await q(op, sql`select id from app.partners where id = ${pt!.id}::uuid`)).toHaveLength(0);
    expect(await q(rc, sql`select id from app.partners where id = ${pt!.id}::uuid`)).toHaveLength(1);
    expect(await q(O2.owner.id, sql`select id from app.voucher_redemptions where id = ${r3!.id}::uuid`)).toHaveLength(0);
  });
});
