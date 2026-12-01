/** D-059: marketing & communications (migrations 2400+). */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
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
