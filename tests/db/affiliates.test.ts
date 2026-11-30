/** D-058: affiliates & commissions (migrations 2300+). */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { admin, expectSqlState, orgWithRoles, sqlAs } from "./helpers";

let O: Awaited<ReturnType<typeof orgWithRoles>>;
let O2: Awaited<ReturnType<typeof orgWithRoles>>;
let owner: string, mkt: string, recep: string, ops: string;
const q = <T extends Record<string, unknown> = Record<string, unknown>>(u: string, s: ReturnType<typeof sql>) => sqlAs<T>(u, "aal2", s);

beforeAll(async () => {
  O = await orgWithRoles(["marketing", "receptionist", "operations"], "aff");
  O2 = await orgWithRoles([], "aff2");
  owner = O.owner.id; mkt = O.members.marketing!.id; recep = O.members.receptionist!.id; ops = O.members.operations!.id;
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
