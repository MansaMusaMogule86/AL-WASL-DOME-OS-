/** D-054 (migration 2000): an MFA-exempt DEMO organization works at aal1; every other organization still needs aal2. */
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { admin, createOrg, createUser, expectSqlState, sqlAs } from "./helpers";

describe("MFA exemption for DEMO organizations", () => {
  it("aal1 is enough only in an organization explicitly marked mfa_exempt", async () => {
    const u = await createUser("exempt-owner");
    const exempt = await createOrg(u.id, "exempt");
    const normal = await createOrg(u.id, "normal");
    await admin`update app.organizations set mfa_exempt = true where id = ${exempt}`;
    const can = async (org: string) =>
      (await sqlAs<{ v: boolean }>(u.id, "aal1", sql`select app_private.has_permission(${org}::uuid, 'dashboard.access') as v`))[0]!.v;
    expect(await can(exempt)).toBe(true);
    expect(await can(normal)).toBe(false);
    const perms = await sqlAs(u.id, "aal1", sql`select app.my_permissions(${exempt}::uuid) as p`);
    expect(perms.length).toBeGreaterThan(0);
    const mine = await sqlAs<{ organization_id: string; mfa_exempt: boolean }>(u.id, "aal1", sql`select organization_id, mfa_exempt from app.my_memberships()`);
    expect(mine.find((m) => m.organization_id === exempt)?.mfa_exempt).toBe(true);
  });

  it("the flag cannot be set on a real organization, and the app cannot set it", async () => {
    const u = await createUser("real-owner");
    const org = await createOrg(u.id, "real");
    await admin`update app.organizations set is_demo = false where id = ${org}`;
    await expectSqlState(admin`update app.organizations set mfa_exempt = true where id = ${org}`, "23514");
    await expectSqlState(sqlAs(u.id, "aal2", sql`update app.organizations set mfa_exempt = true where id = ${org}::uuid`), "42501");
  });
});
