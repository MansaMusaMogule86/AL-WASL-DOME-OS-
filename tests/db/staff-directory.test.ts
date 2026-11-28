import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { expectSqlState, orgWithRoles, sqlAs } from "./helpers";

describe("app.staff_directory()", () => {
  it("returns members with e-mail to staff.read holders at aal2", async () => {
    const o = await orgWithRoles(["auditor", "receptionist"], "dir1");
    const rows = await sqlAs<{ email: string; role_key: string }>(
      o.members.auditor!.id,
      "aal2",
      sql`select email, role_key from app.staff_directory(${o.orgId}::uuid)`,
    );
    expect(rows.map((r) => r.role_key).sort()).toEqual(["auditor", "owner", "receptionist"]);
    expect(rows.every((r) => r.email.endsWith("@test.invalid"))).toBe(true);
  });

  it("denies roles without staff.read, staff at aal1, and other organizations", async () => {
    const o = await orgWithRoles(["receptionist", "manager"], "dir2");
    const other = await orgWithRoles([], "dir3");
    await expectSqlState(
      sqlAs(o.members.receptionist!.id, "aal2", sql`select * from app.staff_directory(${o.orgId}::uuid)`),
      "42501",
    );
    await expectSqlState(
      sqlAs(o.members.manager!.id, "aal1", sql`select * from app.staff_directory(${o.orgId}::uuid)`),
      "42501",
    );
    await expectSqlState(
      sqlAs(o.members.manager!.id, "aal2", sql`select * from app.staff_directory(${other.orgId}::uuid)`),
      "42501",
    );
  });
});
