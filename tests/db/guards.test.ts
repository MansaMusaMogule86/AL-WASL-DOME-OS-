/** Privilege-escalation and integrity guards on membership and roles. */
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { organizationMembers, rolePermissions, roles } from "@/db/schema";
import { admin, asUser, expectSqlState, orgWithRoles, systemRoleId } from "./helpers";

describe("membership guards", () => {
  it("a manager cannot promote anyone to owner", async () => {
    const o = await orgWithRoles(["manager", "receptionist"], "g1");
    const ownerRole = await systemRoleId("owner");
    await expectSqlState(
      asUser(o.members.manager!.id, "aal2", (tx) =>
        tx
          .update(organizationMembers)
          .set({ roleId: ownerRole })
          .where(eq(organizationMembers.id, o.members.receptionist!.memberId)),
      ),
      "42501",
    );
  });

  it("a manager cannot demote or suspend the owner", async () => {
    const o = await orgWithRoles(["manager"], "g2");
    const [ownerMember] = await admin`select id from app.organization_members where user_id = ${o.owner.id}`;
    await expectSqlState(
      asUser(o.members.manager!.id, "aal2", (tx) =>
        tx
          .update(organizationMembers)
          .set({ status: "suspended" })
          .where(eq(organizationMembers.id, ownerMember!.id as string)),
      ),
      "42501",
    );
  });

  it("a manager can change a receptionist to operations (audited with reason)", async () => {
    const o = await orgWithRoles(["manager", "receptionist"], "g3");
    const opsRole = await systemRoleId("operations");
    const res = await asUser(
      o.members.manager!.id,
      "aal2",
      (tx) =>
        tx
          .update(organizationMembers)
          .set({ roleId: opsRole })
          .where(eq(organizationMembers.id, o.members.receptionist!.memberId))
          .returning(),
      "Moved to operations shift",
    );
    expect(res).toHaveLength(1);
    const [log] = await admin`
      select actor_user_id, action, reason, before->>'role_id' as before_role, after->>'role_id' as after_role
        from app.audit_logs where entity_id = ${o.members.receptionist!.memberId} and action = 'organization_members.update'`;
    expect(log).toMatchObject({
      actor_user_id: o.members.manager!.id,
      reason: "Moved to operations shift",
      after_role: opsRole,
    });
  });

  it("members cannot change their own role or status", async () => {
    const o = await orgWithRoles(["manager"], "g4");
    await expectSqlState(
      asUser(o.members.manager!.id, "aal2", (tx) =>
        tx
          .update(organizationMembers)
          .set({ status: "suspended" })
          .where(eq(organizationMembers.id, o.members.manager!.memberId)),
      ),
      "42501",
    );
  });

  it("the last active owner cannot be removed (even by another privileged path)", async () => {
    const o = await orgWithRoles([], "g5");
    await expectSqlState(
      admin`update app.organization_members set status = 'removed' where user_id = ${o.owner.id}`,
      "23514",
    );
  });

  it("ownership can be transferred inside one transaction (deferred check)", async () => {
    const o = await orgWithRoles(["manager"], "g6");
    const ownerRole = await systemRoleId("owner");
    const managerRole = await systemRoleId("manager");
    const [ownerMember] = await admin`select id from app.organization_members where user_id = ${o.owner.id}`;
    // Step 1: the owner promotes the manager (members can't edit themselves, so
    // the transfer completes in step 2, performed by the new owner).
    await asUser(o.owner.id, "aal2", (tx) =>
      tx
        .update(organizationMembers)
        .set({ roleId: ownerRole })
        .where(eq(organizationMembers.id, o.members.manager!.memberId)),
    );
    const owners = await admin`
      select count(*)::int as n from app.organization_members m join app.roles r on r.id = m.role_id
       where m.organization_id = ${o.orgId} and r.key = 'owner' and m.status = 'active'`;
    expect(owners[0]!.n).toBe(2);
    // New owner demotes the original owner: allowed because another owner remains.
    await asUser(o.members.manager!.id, "aal2", (tx) =>
      tx.update(organizationMembers).set({ roleId: managerRole }).where(eq(organizationMembers.id, ownerMember!.id as string)),
    );
  });
});

describe("system roles are immutable at runtime", () => {
  it("authenticated users have no write path to roles or role_permissions", async () => {
    const o = await orgWithRoles([], "g7");
    const ownerRole = await systemRoleId("owner");
    await expectSqlState(
      asUser(o.owner.id, "aal2", (tx) => tx.update(roles).set({ nameEn: "God" }).where(eq(roles.id, ownerRole))),
      "42501",
    );
    await expectSqlState(
      asUser(o.owner.id, "aal2", (tx) =>
        tx.insert(rolePermissions).values({ roleId: ownerRole, permissionKey: "audit.read" }),
      ),
      "42501",
    );
    await expectSqlState(
      asUser(o.owner.id, "aal2", (tx) => tx.execute(sql`update app.permissions set is_sensitive = false`)),
      "42501",
    );
  });
});
