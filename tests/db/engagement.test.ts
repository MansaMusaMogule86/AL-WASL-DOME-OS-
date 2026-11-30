/** D-056 (migration 2200): communications log, loyalty points and customer credits. */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withRls } from "@/db/rls";
import * as schema from "@/db/schema";
import { admin, expectSqlState, orgWithRoles, sqlAs } from "./helpers";

const raceClient = postgres(inject("appUrl"), { max: 12, prepare: false, max_pipeline: 1, onnotice: () => {} });
const raceDb = drizzle(raceClient, { schema });
afterAll(() => raceClient.end());

let O: Awaited<ReturnType<typeof orgWithRoles>>;
let owner: string, acct: string, recep: string, ops: string, cust: string, academy: string;
const q = <T extends Record<string, unknown> = Record<string, unknown>>(u: string, s: ReturnType<typeof sql>) => sqlAs<T>(u, "aal2", s);
const one = async <T,>(p: Promise<Record<string, unknown>[]>, k = "v") => (await p)[0]![k] as T;

beforeAll(async () => {
  O = await orgWithRoles(["accountant", "receptionist", "operations"], "eng");
  owner = O.owner.id; acct = O.members.accountant!.id; recep = O.members.receptionist!.id; ops = O.members.operations!.id;
  cust = (await admin`insert into app.customers (organization_id, full_name, phone, created_by) values (${O.orgId}, 'DEMO Loyal Larry', '+971501112222', ${owner}) returning id`)[0]!.id as string;
  academy = (await admin`insert into app.academies (organization_id, name_en, category, created_by) values (${O.orgId}, 'DEMO Comms Academy', 'football_academy', ${owner}) returning id`)[0]!.id as string;
});

describe("communications", () => {
  it("templates and a log; entries are immutable; WhatsApp needs a phone; read-only roles cannot log", async () => {
    const tpl = await one<string>(q(recep, sql`insert into app.message_templates (organization_id, name, body_en, created_by)
      values (${O.orgId}::uuid, 'DEMO Reminder', 'Hello {contact}', ${recep}::uuid) returning id as v`));
    const log = (u: string, channel: string, phone: string | null) => q(u, sql`insert into app.communications
      (organization_id, academy_id, contact_phone, channel, body, template_id, created_by)
      values (${O.orgId}::uuid, ${academy}::uuid, ${phone}, ${channel}, 'DEMO hello', ${tpl}::uuid, ${u}::uuid) returning id`);
    const [row] = await log(recep, "whatsapp", "+971503334444");
    await expectSqlState(log(recep, "whatsapp", null), "23514");
    await expectSqlState(log(ops, "phone_call", null), "42501");
    expect(await q(ops, sql`select id from app.communications where academy_id = ${academy}::uuid`)).toHaveLength(1);
    await expectSqlState(admin`update app.communications set body = 'x' where id = ${row!.id as string}`, "AW070");
  });
});

describe("loyalty", () => {
  it("awards, redeems only with enough points (even concurrently), adjusts with a reason, derives tiers", async () => {
    await admin`insert into app.loyalty_settings (organization_id, silver_at, gold_at) values (${O.orgId}, 50, 100)`;
    expect(Number(await one(q(recep, sql`select app.loyalty_award(${cust}::uuid, 60, 'DEMO visits') as v`)))).toBe(60);
    const reward = await one<string>(q(owner, sql`insert into app.loyalty_rewards (organization_id, name_en, points_cost)
      values (${O.orgId}::uuid, 'DEMO Free hour', 25) returning id as v`));
    const results = await Promise.allSettled(Array.from({ length: 5 }, () =>
      withRls(raceDb, { claims: { sub: recep, aal: "aal2" }, requestId: randomUUID() }, (tx) => tx.execute(sql`select app.loyalty_redeem(${cust}::uuid, ${reward}::uuid)`))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);   // 60 points → exactly two 25-point rewards
    const [bal] = await admin`select points, lifetime_earned, tier from app.loyalty_balances where customer_id = ${cust}`;
    expect(bal).toMatchObject({ points: 10, lifetime_earned: 60, tier: "silver" });
    await expectSqlState(q(recep, sql`select app.loyalty_adjust(${cust}::uuid, -11, 'DEMO too much')`), "AW051");
    await expectSqlState(q(recep, sql`select app.loyalty_adjust(${cust}::uuid, 5, '')`), "AW024");
    await expectSqlState(q(acct, sql`select app.loyalty_award(${cust}::uuid, 5, 'x')`), "42501");
    await admin`update app.loyalty_settings set enabled = false where organization_id = ${O.orgId}`;
    await expectSqlState(q(recep, sql`select app.loyalty_award(${cust}::uuid, 5, 'x')`), "AW080");
  });
});

describe("customer credits", () => {
  it("top-up, use (never below zero, even concurrently), goodwill needs credits.issue, reversals once and only if unspent", async () => {
    await expectSqlState(q(recep, sql`select app.add_customer_credit(${cust}::uuid, 'goodwill', 1000::bigint, null, null, 'DEMO sorry')`), "42501");
    expect(Number(await one(q(recep, sql`select app.add_customer_credit(${cust}::uuid, 'topup', 30000::bigint, 'cash', 'DEMO RCPT', null) as v`)))).toBe(30000);
    const results = await Promise.allSettled(Array.from({ length: 5 }, () =>
      withRls(raceDb, { claims: { sub: recep, aal: "aal2" }, requestId: randomUUID() }, (tx) => tx.execute(sql`select app.use_customer_credit(${cust}::uuid, 10000::bigint, 'DEMO booking')`))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    const [b1] = await admin`select balance_minor, total_added_minor, total_used_minor from app.customer_credit_balances where customer_id = ${cust}`;
    expect(b1).toMatchObject({ balance_minor: "0", total_added_minor: "30000", total_used_minor: "30000" });
    const [topup] = await admin`select id from app.customer_credit_entries where customer_id = ${cust} and kind = 'topup'`;
    await expectSqlState(q(acct, sql`select app.reverse_credit_entry(${topup!.id as string}::uuid, 'DEMO mistake')`), "AW051"); // already spent
    await q(acct, sql`select app.add_customer_credit(${cust}::uuid, 'goodwill', 5000::bigint, null, null, 'DEMO late pitch')`);
    const [gw] = await admin`select id from app.customer_credit_entries where customer_id = ${cust} and kind = 'goodwill'`;
    expect(Number(await one(q(acct, sql`select app.reverse_credit_entry(${gw!.id as string}::uuid, 'DEMO entered twice') as v`)))).toBe(0);
    await expectSqlState(q(acct, sql`select app.reverse_credit_entry(${gw!.id as string}::uuid, 'again')`), "AW020");
    await expectSqlState(admin`delete from app.customer_credit_entries where id = ${gw!.id as string}`, "AW070");
    await expectSqlState(q(recep, sql`select app.use_customer_credit(${cust}::uuid, 1::bigint, 'x')`), "AW051");
  });
});
