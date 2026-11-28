/**
 * AC2 / AC5: the full role × permission matrix, evaluated by the database, and
 * MFA (aal2) enforcement for staff roles.
 */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { organizations } from "@/db/schema";
import {
  NON_STAFF_ROLES,
  PERMISSIONS,
  ROLE_GRANTS,
  STAFF_ROLES,
  type SystemRole,
} from "@/modules/permissions/catalogue";
import { admin, asUser, orgWithRoles, sqlAs } from "./helpers";

const ALL_ROLES = [...STAFF_ROLES.filter((r) => r !== "owner"), ...NON_STAFF_ROLES] as const;
let org: Awaited<ReturnType<typeof orgWithRoles>>;
const userFor = (role: SystemRole) => (role === "owner" ? org.owner.id : org.members[role]!.id);

beforeAll(async () => {
  org = await orgWithRoles([...ALL_ROLES], "matrix");
});

describe("seed matches docs/PERMISSION_MATRIX.md (catalogue.ts)", () => {
  it("permission catalogue is identical", async () => {
    const rows = await admin`select key from app.permissions order by key`;
    expect(rows.map((r) => r.key)).toEqual([...PERMISSIONS].sort());
  });

  it("system role grants are identical", async () => {
    const rows = await admin`
      select r.key as role, coalesce(array_agg(rp.permission_key order by rp.permission_key)
                                     filter (where rp.permission_key is not null), '{}') as perms
        from app.roles r left join app.role_permissions rp on rp.role_id = r.id
       where r.organization_id is null group by r.key`;
    const actual = Object.fromEntries(rows.map((r) => [r.role, r.perms]));
    const expected = Object.fromEntries(
      Object.entries(ROLE_GRANTS).map(([k, v]) => [k, [...v].sort()]),
    );
    expect(actual).toEqual(expected);
  });
});

describe("has_permission() for every role × permission at aal2", () => {
  for (const role of ["owner", ...ALL_ROLES] as SystemRole[]) {
    it(`${role}`, async () => {
      for (const perm of PERMISSIONS) {
        const [row] = await sqlAs<{ ok: boolean }>(
          userFor(role),
          "aal2",
          sql`select app_private.has_permission(${org.orgId}::uuid, ${perm}) as ok`,
        );
        expect({ role, perm, ok: row!.ok }).toEqual({ role, perm, ok: ROLE_GRANTS[role].includes(perm) });
      }
    });
  }
});

describe("MFA enforcement in the database (AC5)", () => {
  it("staff roles have no permissions and no organization visibility at aal1", async () => {
    for (const role of STAFF_ROLES) {
      const perms = await sqlAs<{ p: string }>(
        userFor(role),
        "aal1",
        sql`select app.my_permissions(${org.orgId}::uuid) as p`,
      );
      expect({ role, perms }).toEqual({ role, perms: [] });
      const orgs = await asUser(userFor(role), "aal1", (tx) => tx.select().from(organizations));
      expect({ role, visible: orgs.length }).toEqual({ role, visible: 0 });
    }
  });

  it("staff can still list their memberships at aal1 (to be told to enrol MFA)", async () => {
    const rows = await sqlAs<{ role_key: string; is_staff: boolean }>(
      org.members.receptionist!.id,
      "aal1",
      sql`select role_key, is_staff from app.my_memberships()`,
    );
    expect(rows).toEqual([{ role_key: "receptionist", is_staff: true }]);
  });

  it("my_permissions at aal2 returns exactly the role's grants", async () => {
    for (const role of STAFF_ROLES) {
      const rows = await sqlAs<{ p: string }>(
        userFor(role),
        "aal2",
        sql`select app.my_permissions(${org.orgId}::uuid) as p`,
      );
      expect(rows.map((r) => r.p).sort()).toEqual([...ROLE_GRANTS[role]].sort());
    }
  });

  it("suspended members and suspended organizations lose all permissions", async () => {
    const extra = await orgWithRoles(["manager"], "suspend");
    await admin`update app.organization_members set status = 'suspended' where id = ${extra.members.manager!.memberId}`;
    const [m] = await sqlAs<{ ok: boolean }>(
      extra.members.manager!.id,
      "aal2",
      sql`select app_private.has_permission(${extra.orgId}::uuid, 'dashboard.access') as ok`,
    );
    expect(m!.ok).toBe(false);

    await admin`update app.organizations set status = 'suspended' where id = ${extra.orgId}`;
    const [o] = await sqlAs<{ ok: boolean }>(
      extra.owner.id,
      "aal2",
      sql`select app_private.has_permission(${extra.orgId}::uuid, 'dashboard.access') as ok`,
    );
    expect(o!.ok).toBe(false);
  });
});
