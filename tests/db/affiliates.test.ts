/** D-058: affiliates & commissions (migrations 2300+). */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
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
