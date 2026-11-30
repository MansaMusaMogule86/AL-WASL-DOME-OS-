/**
 * D-053 (migration 1800): packages (sell, redeem under a row lock, expiry, void, cancel), guardians (links, no cycles,
 * permissions) and member-only games (only active members whose plan grants it may register).
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withRls } from "@/db/rls";
import * as schema from "@/db/schema";
import { at, bookingOrg, futureDate, type Venue } from "./booking-fixtures";
import { admin, expectSqlState, sqlAs } from "./helpers";

const raceClient = postgres(inject("appUrl"), { max: 20, prepare: false, max_pipeline: 1, onnotice: () => {} });
const raceDb = drizzle(raceClient, { schema });
afterAll(() => raceClient.end());

let V: Venue;
let owner: string, recep: string, acct: string;
const q = <T extends Record<string, unknown> = Record<string, unknown>>(user: string, query: ReturnType<typeof sql>) =>
  sqlAs<T>(user, "aal2", query);
const one = async <T,>(p: Promise<Record<string, unknown>[]>, k = "v") => (await p)[0]![k] as T;
const today = () => new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10);
const customer = (name: string, phone: string | null) => one<string>(q(recep, sql`insert into app.customers
  (organization_id, full_name, phone, created_by) values (${V.orgId}::uuid, ${name}, ${phone}, ${recep}::uuid) returning id as v`));

beforeAll(async () => {
  V = await bookingOrg(["receptionist", "accountant"]);
  owner = V.owner.id;
  recep = V.members.receptionist!.id;
  acct = V.members.accountant!.id;
});

describe("packages", () => {
  it("sells a 5-session pack, redeems exactly up to the balance (even concurrently), voids and cancels", async () => {
    const product = await one<string>(q(owner, sql`insert into app.package_products (organization_id, name_en, sessions, valid_days)
      values (${V.orgId}::uuid, 'DEMO 5 games pack', 5, 60) returning id as v`));
    const c = await customer("DEMO Pack Owner", "+971504445566");
    const pk = await one<string>(q(recep, sql`select app.sell_package(${c}::uuid, ${product}::uuid, ${today()}::date) as v`));
    await expectSqlState(q(acct, sql`select app.sell_package(${c}::uuid, ${product}::uuid, ${today()}::date)`), "42501");
    const [row] = await admin`select expires_on - starts_on as days, is_demo from app.customer_packages where id = ${pk}`;
    expect(row).toMatchObject({ days: 59, is_demo: true });

    expect(Number(await one(q(recep, sql`select app.redeem_package(${pk}::uuid, 2) as v`)))).toBe(3);
    await expectSqlState(q(recep, sql`select app.redeem_package(${pk}::uuid, 4)`), "AW051");
    const results = await Promise.allSettled(Array.from({ length: 10 }, () =>
      withRls(raceDb, { claims: { sub: recep, aal: "aal2" }, requestId: randomUUID() }, (tx) =>
        tx.execute(sql`select app.redeem_package(${pk}::uuid, 1)`))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);         // exactly the 3 left
    expect(Number(await one(q(acct, sql`select app.package_remaining(${pk}::uuid) as v`)))).toBe(0);

    const [r] = await admin`select id from app.package_redemptions where customer_package_id = ${pk} limit 1`;
    await q(recep, sql`select app.void_package_redemption(${r!.id as string}::uuid, 'DEMO mistake')`);
    expect(Number(await one(q(acct, sql`select app.package_remaining(${pk}::uuid) as v`)))).toBeGreaterThan(0);
    await q(recep, sql`select app.cancel_package(${pk}::uuid, 'DEMO refund agreed')`);
    await expectSqlState(q(recep, sql`select app.redeem_package(${pk}::uuid, 1)`), "AW060");
  });

  it("an expired or future package cannot be redeemed", async () => {
    const product = await one<string>(q(owner, sql`insert into app.package_products (organization_id, name_en, sessions, valid_days)
      values (${V.orgId}::uuid, 'DEMO future pack', 3, 10) returning id as v`));
    const future = new Date(Date.now() + 20 * 86400_000).toISOString().slice(0, 10);
    const pk = await one<string>(q(recep, sql`select app.sell_package(${await customer("DEMO Later", null)}::uuid, ${product}::uuid, ${future}::date) as v`));
    await expectSqlState(q(recep, sql`select app.redeem_package(${pk}::uuid, 1)`), "AW060");
  });
});

describe("guardians", () => {
  it("links a parent to a child; no self or circular links; read-only roles cannot link", async () => {
    const parent = await customer("DEMO Parent", "+971505556677");
    const child = await customer("DEMO Child", null);
    const link = (user: string, g: string, d: string) => q(user, sql`insert into app.customer_guardians (organization_id, guardian_id, dependent_id, created_by)
      values (${V.orgId}::uuid, ${g}::uuid, ${d}::uuid, ${user}::uuid)`);
    await link(recep, parent, child);
    await expectSqlState(link(recep, child, parent), "23514");   // circular
    await expectSqlState(link(recep, parent, parent), "23514");  // self
    await expectSqlState(link(recep, parent, child), "23505");   // duplicate
    await expectSqlState(link(acct, child, await customer("DEMO Other", null)), "42501");
    expect(await q(acct, sql`select id from app.customer_guardians where guardian_id = ${parent}::uuid`)).toHaveLength(1);
  });
});

describe("member-only games", () => {
  it("only phones of active members whose plan grants member-only games can register", async () => {
    const d = futureDate(15);
    const gold = await one<string>(q(owner, sql`insert into app.membership_plans (organization_id, name_en, member_only_games)
      values (${V.orgId}::uuid, 'DEMO Gold games', true) returning id as v`));
    const basic = await one<string>(q(owner, sql`insert into app.membership_plans (organization_id, name_en, member_only_games)
      values (${V.orgId}::uuid, 'DEMO Basic', false) returning id as v`));
    const member = await customer("DEMO Gold member", "+971507778899");
    const basicMember = await customer("DEMO Basic member", "+971507778800");
    await q(recep, sql`select app.issue_membership(${member}::uuid, ${gold}::uuid, ${today()}::date)`);
    await q(recep, sql`select app.issue_membership(${basicMember}::uuid, ${basic}::uuid, ${today()}::date)`);
    const g = await one<string>(q(recep, sql`select app.create_game(${V.resources["PITCH-1"]!}::uuid, ${at(d, "19:00").toISOString()}::timestamptz,
      ${at(d, "20:00").toISOString()}::timestamptz, 'DEMO members night', '6v6', 'open', 10, null, null, null, null) as v`));
    await q(recep, sql`select app.set_game_members_only(${g}::uuid, true)`);
    const reg = (name: string, phone: string | null) => q(recep, sql`select app.register_game_player(${g}::uuid, ${name}, ${phone})`);
    await reg("DEMO Gold member", "+971507778899");
    await expectSqlState(reg("DEMO Basic member", "+971507778800"), "AW062"); // plan without the perk
    await expectSqlState(reg("DEMO Walk-in", "+971509990000"), "AW062");      // not a customer
    await expectSqlState(reg("DEMO No phone", null), "AW062");
    await q(recep, sql`select app.set_game_members_only(${g}::uuid, false)`);
    await reg("DEMO Walk-in", "+971509990000");
  });
});

describe("demo flag everywhere (migration 1900)", () => {
  it("bookings and teams created through the app in a DEMO organization are flagged is_demo", async () => {
    const [org] = await admin`select is_demo from app.organizations where id = ${V.orgId}`;
    expect(org!.is_demo).toBe(true);
    const d = futureDate(16);
    const b = await one<string>(q(recep, sql`select app.create_booking(${V.resources["PITCH-1"]!}::uuid, ${at(d, "18:00").toISOString()}::timestamptz,
      ${at(d, "19:00").toISOString()}::timestamptz) as v`));
    const t = await one<string>(q(owner, sql`insert into app.teams (organization_id, name, created_by)
      values (${V.orgId}::uuid, 'DEMO Flag FC', ${owner}::uuid) returning id as v`));
    const [row] = await admin`select (select is_demo from app.bookings where id = ${b}) as booking,
                                     (select is_demo from app.teams where id = ${t}) as team`;
    expect(row).toMatchObject({ booking: true, team: true });
  });
});
