/**
 * AC2 / AC3: organization isolation at the database level, independent of any
 * application check. Two organizations; every owner tries to read and write the
 * other organization's rows through RLS.
 */
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import {
  auditLogs,
  organizationInvitations,
  organizationMembers,
  organizations,
  organizationSettings,
  profiles,
  staffProfiles,
  venues,
} from "@/db/schema";
import { admin, asUser, expectSqlState, newInviteToken, orgWithRoles, systemRoleId } from "./helpers";

let A: Awaited<ReturnType<typeof orgWithRoles>>;
let B: Awaited<ReturnType<typeof orgWithRoles>>;

beforeAll(async () => {
  A = await orgWithRoles(["manager", "receptionist"], "iso-a");
  B = await orgWithRoles(["manager", "receptionist"], "iso-b");
  for (const o of [A, B]) {
    await admin`insert into app.venues (organization_id, name_en, name_ar, is_demo)
                values (${o.orgId}, 'TEST Venue', 'مرفق', true)`;
    await admin`insert into app.staff_profiles (organization_id, member_id, employee_code)
                values (${o.orgId}, ${o.members.manager!.memberId}, 'E1')`;
    const { hash } = newInviteToken();
    await admin`insert into app.organization_invitations (organization_id, email, role_id, token_hash, invited_by, expires_at)
                values (${o.orgId}, ${`x-${o.orgId.slice(0, 6)}@test.invalid`}, ${await systemRoleId("receptionist")},
                        ${hash}, ${o.owner.id}, now() + interval '1 day')`;
  }
});

const tables = [
  ["organizations", organizations, (o: string) => eq(organizations.id, o)],
  ["venues", venues, (o: string) => eq(venues.organizationId, o)],
  ["organization_members", organizationMembers, (o: string) => eq(organizationMembers.organizationId, o)],
  ["organization_invitations", organizationInvitations, (o: string) => eq(organizationInvitations.organizationId, o)],
  ["staff_profiles", staffProfiles, (o: string) => eq(staffProfiles.organizationId, o)],
  ["organization_settings", organizationSettings, (o: string) => eq(organizationSettings.organizationId, o)],
  ["audit_logs", auditLogs, (o: string) => eq(auditLogs.organizationId, o)],
] as const;

describe("tenant isolation (RLS)", () => {
  for (const [name, table, byOrg] of tables) {
    it(`${name}: owner of A sees own rows and none of B`, async () => {
      const own = await asUser(A.owner.id, "aal2", (tx) => tx.select().from(table).where(byOrg(A.orgId)));
      const other = await asUser(A.owner.id, "aal2", (tx) => tx.select().from(table).where(byOrg(B.orgId)));
      expect(own.length).toBeGreaterThan(0);
      expect(other).toHaveLength(0);
    });
  }

  it("updates against another organization affect zero rows", async () => {
    const res = await asUser(A.owner.id, "aal2", (tx) =>
      tx.update(organizations).set({ displayNameEn: "HACKED" }).where(eq(organizations.id, B.orgId)).returning(),
    );
    expect(res).toHaveLength(0);
    const [b] = await admin`select display_name_en from app.organizations where id = ${B.orgId}`;
    expect(b!.display_name_en).not.toBe("HACKED");

    const mem = await asUser(A.owner.id, "aal2", (tx) =>
      tx
        .update(organizationMembers)
        .set({ status: "suspended" })
        .where(eq(organizationMembers.id, B.members.receptionist!.memberId))
        .returning(),
    );
    expect(mem).toHaveLength(0);
  });

  it("inserts into another organization are rejected by policy", async () => {
    await expectSqlState(
      asUser(A.owner.id, "aal2", (tx) =>
        tx.insert(venues).values({ organizationId: B.orgId, nameEn: "Intruder", nameAr: "دخيل" } as never),
      ),
      "42501",
    );
    const { hash } = newInviteToken();
    await expectSqlState(
      asUser(A.owner.id, "aal2", async (tx) =>
        tx.insert(organizationInvitations).values({
          organizationId: B.orgId,
          email: "evil@test.invalid",
          roleId: await systemRoleId("manager"),
          tokenHash: hash,
          invitedBy: A.owner.id,
          expiresAt: new Date(Date.now() + 86_400_000),
        } as never),
      ),
      "42501",
    );
  });

  it("profiles of another organization's members are invisible", async () => {
    const rows = await asUser(A.owner.id, "aal2", (tx) =>
      tx.select().from(profiles).where(eq(profiles.id, B.members.receptionist!.id)),
    );
    expect(rows).toHaveLength(0);
  });

  it("no DELETE privilege on any tenant table", async () => {
    for (const t of ["organizations", "venues", "organization_members", "audit_logs", "staff_profiles"]) {
      await expectSqlState(
        asUser(A.owner.id, "aal2", (tx) => tx.execute(sql.raw(`delete from app.${t}`))),
        "42501",
      );
    }
  });
});

describe("cross-organization references are impossible (AC3)", () => {
  it("staff_profiles cannot point at another organization's member (composite FK)", async () => {
    await expectSqlState(
      admin`insert into app.staff_profiles (organization_id, member_id) values (${A.orgId}, ${B.members.receptionist!.memberId})`,
      "23503",
    );
  });

  it("members cannot be assigned a custom role of another organization", async () => {
    const [role] = await admin`insert into app.roles (organization_id, key, name_en, name_ar, is_system, is_staff)
                              values (${B.orgId}, 'custom_b', 'Custom B', 'مخصص', false, true) returning id`;
    await expectSqlState(
      admin`update app.organization_members set role_id = ${role!.id} where id = ${A.members.receptionist!.memberId}`,
      "23503",
    );
  });
});
