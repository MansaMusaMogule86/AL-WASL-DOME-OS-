/**
 * Customers & memberships (D-052, migration 1700): customer uniqueness and permissions, membership issue/overlap/cancel,
 * digital and NFC card lookup, card blocking, monthly perk balances under a lock, demo flagging and isolation.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withRls } from "@/db/rls";
import * as schema from "@/db/schema";
import { admin, expectSqlState, orgWithRoles, sqlAs } from "./helpers";

// Dedicated pool so the perk race really runs in parallel transactions (like booking-race.test.ts).
const raceClient = postgres(inject("appUrl"), { max: 20, prepare: false, max_pipeline: 1, onnotice: () => {} });
const raceDb = drizzle(raceClient, { schema });
afterAll(() => raceClient.end());

type Org = Awaited<ReturnType<typeof orgWithRoles>>;
let O: Org;
let owner: string, recep: string, acct: string, mkt: string;
const q = <T extends Record<string, unknown> = Record<string, unknown>>(user: string, query: ReturnType<typeof sql>) =>
  sqlAs<T>(user, "aal2", query);
const one = async <T,>(p: Promise<Record<string, unknown>[]>, k = "v") => (await p)[0]![k] as T;
const today = () => new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10); // Asia/Dubai (UTC+4, no DST)

const customer = (user: string, name: string, phone: string | null) =>
  one<string>(q(user, sql`insert into app.customers (organization_id, full_name, phone, created_by)
    values (${O.orgId}::uuid, ${name}, ${phone}, ${user}::uuid) returning id as v`));
const plan = (name: string, hours: number, guests: number, period = "monthly") =>
  one<string>(q(owner, sql`insert into app.membership_plans (organization_id, name_en, billing_period, free_hours_per_month, guest_passes_per_month)
    values (${O.orgId}::uuid, ${name}, ${period}, ${hours}, ${guests}) returning id as v`));
const issue = (user: string, c: string, p: string, starts = today()) =>
  one<string>(q(user, sql`select app.issue_membership(${c}::uuid, ${p}::uuid, ${starts}::date) as v`));
const lookup = (user: string, code: string) =>
  q<{ full_name: string; valid: boolean; via: string; status: string; free_hours_left: number; guest_passes_left: number }>(
    user, sql`select * from app.lookup_member_card(${O.orgId}::uuid, ${code})`);

beforeAll(async () => {
  O = await orgWithRoles(["receptionist", "accountant", "marketing"], "mbr");
  owner = O.owner.id;
  recep = O.members.receptionist!.id;
  acct = O.members.accountant!.id;
  mkt = O.members.marketing!.id;
});

describe("customers", () => {
  it("phone is unique per organization; reception creates, accountant reads, marketing sees nothing", async () => {
    const c = await customer(recep, "DEMO Ahmed", "+971501112233");
    await expectSqlState(customer(recep, "DEMO Ahmed again", "+971501112233"), "23505");
    await expectSqlState(customer(acct, "DEMO Nope", "+971501112244"), "42501");
    expect(await q(acct, sql`select id from app.customers where id = ${c}::uuid`)).toHaveLength(1);
    expect(await q(mkt, sql`select id from app.customers`)).toEqual([]);   // segment-level only (PERMISSION_MATRIX note 7)
    const [row] = await admin`select is_demo from app.customers where id = ${c}`;
    expect(row!.is_demo).toBe(true);                                       // demo org → flagged automatically (rule 12)
    await expectSqlState(q(recep, sql`update app.customers set marketing_consent = true where id = ${c}::uuid`), "23514"); // consent needs a timestamp
  });
});

describe("memberships", () => {
  it("issues a monthly membership with a digital card; overlapping memberships are refused; cancel blocks cards", async () => {
    const c = await customer(recep, "DEMO Sara", "+971502223344");
    const gold = await plan("DEMO Gold", 2, 4);
    const m = await issue(recep, c, gold);
    const [row] = await admin`select card_number, starts_on::text as s, ends_on::text as e from app.memberships where id = ${m}`;
    expect(row!.card_number).toMatch(/^M-[A-Z0-9]{8}$/);
    const start = new Date(`${row!.s}T00:00:00Z`);
    const expectedEnd = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, start.getUTCDate() - 1)).toISOString().slice(0, 10);
    expect(row!.e).toBe(expectedEnd);
    await expectSqlState(issue(recep, c, gold), "AW061");
    await expectSqlState(issue(acct, c, gold), "42501");

    const [found] = await lookup(recep, String(row!.card_number).toLowerCase());
    expect(found).toMatchObject({ full_name: "DEMO Sara", valid: true, via: "digital", free_hours_left: 2, guest_passes_left: 4 });

    // NFC: reader output with separators normalises to the same UID; a UID can be active on one card only.
    await q(recep, sql`select app.link_membership_card(${m}::uuid, '04:a2:b3:c4:d5:e6:80')`);
    expect((await lookup(recep, "04A2B3C4D5E680"))[0]).toMatchObject({ full_name: "DEMO Sara", via: "nfc" });
    const other = await issue(recep, await customer(recep, "DEMO Omar", "+971503334455"), gold);
    await expectSqlState(q(recep, sql`select app.link_membership_card(${other}::uuid, '04A2B3C4D5E680')`), "23505");
    expect(await lookup(recep, "FFFF0000")).toEqual([]);                    // unknown card → nothing

    await expectSqlState(q(recep, sql`select app.cancel_membership(${m}::uuid, ' ')`), "AW024");
    await q(recep, sql`select app.cancel_membership(${m}::uuid, 'DEMO moved abroad')`);
    expect(await lookup(recep, "04A2B3C4D5E680")).toEqual([]);              // card blocked with the membership
    expect((await lookup(recep, String(row!.card_number)))[0]).toMatchObject({ valid: false, status: "cancelled" });
    await issue(recep, c, gold);                                            // a new one is allowed after cancelling
  });

  it("perks are limited per Dubai calendar month and serialised; voiding restores the balance", async () => {
    const silver = await plan("DEMO Silver", 1, 2);
    const m = await issue(recep, await customer(recep, "DEMO Huda", null), silver);
    const use = (kind: string, n: number) => q(recep, sql`select app.use_membership_perk(${m}::uuid, ${kind}, ${n}, 'DEMO')`);
    await use("guest_pass", 1);
    await expectSqlState(use("guest_pass", 2), "AW051");                     // 1 left
    const results = await Promise.allSettled(Array.from({ length: 12 }, () =>
      withRls(raceDb, { claims: { sub: recep, aal: "aal2" }, requestId: randomUUID() }, (tx) =>
        tx.execute(sql`select app.use_membership_perk(${m}::uuid, 'free_hour', 1, 'DEMO race')`))));
    const used = await admin`select count(*)::int as n from app.membership_usage where membership_id = ${m} and kind = 'free_hour'`;
    expect({ fulfilled: results.filter((r) => r.status === "fulfilled").length, rows: used[0]!.n }).toEqual({ fulfilled: 1, rows: 1 });
    const [b] = await q<{ free_hours_left: number; guest_passes_left: number }>(acct, sql`select * from app.membership_balance(${m}::uuid)`);
    expect(b).toMatchObject({ free_hours_left: 0, guest_passes_left: 1 });
    const [u] = await admin`select id from app.membership_usage where membership_id = ${m} and kind = 'free_hour'`;
    await q(recep, sql`select app.void_membership_usage(${u!.id as string}::uuid, 'DEMO entered by mistake')`);
    expect((await q<{ free_hours_left: number }>(acct, sql`select * from app.membership_balance(${m}::uuid)`))[0]!.free_hours_left).toBe(1);
    await expectSqlState(q(recep, sql`delete from app.membership_usage where id = ${u!.id as string}::uuid`), "42501");
  });

  it("a future-dated membership is not valid today; another organization sees nothing", async () => {
    const p = await plan("DEMO Yearly", 0, 0, "yearly");
    const future = new Date(Date.now() + 40 * 86400_000).toISOString().slice(0, 10);
    const m = await issue(recep, await customer(recep, "DEMO Future", null), p, future);
    const [row] = await admin`select card_number from app.memberships where id = ${m}`;
    expect((await lookup(recep, String(row!.card_number)))[0]!.valid).toBe(false);
    await expectSqlState(q(recep, sql`select app.use_membership_perk(${m}::uuid, 'guest_pass', 1)`), "AW060");
    const other = await orgWithRoles([], "mbr-other");
    await expectSqlState(q(other.owner.id, sql`select * from app.lookup_member_card(${O.orgId}::uuid, ${String(row!.card_number)})`), "42501");
    expect(await q(other.owner.id, sql`select id from app.memberships where organization_id = ${O.orgId}::uuid`)).toEqual([]);
    expect(await sqlAs(recep, "aal1", sql`select id from app.customers`)).toEqual([]);
  });
});
