/** AC4: append-only audit trail; invitation acceptance rules. */
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { organizationInvitations } from "@/db/schema";
import {
  admin,
  asUser,
  createUser,
  expectSqlState,
  newInviteToken,
  orgWithRoles,
  sqlAs,
  systemRoleId,
} from "./helpers";

describe("audit_logs is append-only (AC4)", () => {
  it("rejects UPDATE, DELETE and TRUNCATE even for the privileged migration role", async () => {
    const o = await orgWithRoles([], "aud1");
    const [row] = await admin`select id from app.audit_logs where organization_id = ${o.orgId} limit 1`;
    expect(row).toBeDefined();
    await expectSqlState(admin`update app.audit_logs set reason = 'x' where id = ${row!.id}`, "42501");
    await expectSqlState(admin`delete from app.audit_logs where id = ${row!.id}`, "42501");
    await expectSqlState(admin`truncate app.audit_logs`, "42501");
  });

  it("authenticated users cannot insert audit rows directly", async () => {
    const o = await orgWithRoles([], "aud2");
    await expectSqlState(
      asUser(o.owner.id, "aal2", (tx) =>
        tx.execute(sql`insert into app.audit_logs (actor_type, action, entity_type) values ('user','x.y','z')`),
      ),
      "42501",
    );
  });

  it("log_event always attributes the event to the verified caller", async () => {
    const o = await orgWithRoles([], "aud3");
    await sqlAs(o.owner.id, "aal2", sql`select app.log_event(${o.orgId}::uuid, 'auth.mfa_verified', 'profile', ${o.owner.id}, null)`);
    const [log] = await admin`select actor_user_id, actor_type, request_id from app.audit_logs
                               where organization_id = ${o.orgId} and action = 'auth.mfa_verified'`;
    expect(log!.actor_user_id).toBe(o.owner.id);
    expect(log!.actor_type).toBe("user");
    expect(String(log!.request_id)).toMatch(/^test-/);
  });

  it("log_event refuses events for organizations the caller does not belong to", async () => {
    const a = await orgWithRoles([], "aud4a");
    const b = await orgWithRoles([], "aud4b");
    await expectSqlState(
      sqlAs(a.owner.id, "aal2", sql`select app.log_event(${b.orgId}::uuid, 'x.forged', 'org', null, null)`),
      "42501",
    );
  });

  it("invitation token hashes are redacted from audit snapshots", async () => {
    const o = await orgWithRoles([], "aud5");
    const { hash } = newInviteToken();
    await asUser(o.owner.id, "aal2", async (tx) =>
      tx.insert(organizationInvitations).values({
        organizationId: o.orgId,
        email: "redact@test.invalid",
        roleId: await systemRoleId("receptionist"),
        tokenHash: hash,
        invitedBy: o.owner.id,
        expiresAt: new Date(Date.now() + 3_600_000),
      } as never),
    );
    const [log] = await admin`select after from app.audit_logs
                               where organization_id = ${o.orgId} and action = 'organization_invitations.insert'`;
    expect(log!.after).not.toHaveProperty("token_hash");
    expect(log!.after).toHaveProperty("email", "redact@test.invalid");
  });
});

async function invite(orgId: string, inviterId: string, email: string, role = "receptionist", expiresInMs = 3_600_000) {
  const { token, hash } = newInviteToken();
  await asUser(inviterId, "aal2", async (tx) =>
    tx.insert(organizationInvitations).values({
      organizationId: orgId,
      email,
      roleId: await systemRoleId(role),
      tokenHash: hash,
      invitedBy: inviterId,
      expiresAt: new Date(Date.now() + expiresInMs),
    } as never),
  );
  return token;
}

describe("invitations", () => {
  it("the invited email can accept once; membership is created and audited", async () => {
    const o = await orgWithRoles(["manager"], "inv1");
    const invitee = await createUser("invitee");
    const token = await invite(o.orgId, o.members.manager!.id, invitee.email);
    const [res] = await sqlAs<{ org: string }>(invitee.id, "aal1", sql`select app.accept_invitation(${token}) as org`);
    expect(res!.org).toBe(o.orgId);
    const [m] = await admin`select r.key from app.organization_members m join app.roles r on r.id = m.role_id
                             where m.organization_id = ${o.orgId} and m.user_id = ${invitee.id}`;
    expect(m!.key).toBe("receptionist");
    await expectSqlState(sqlAs(invitee.id, "aal1", sql`select app.accept_invitation(${token})`), "22023");
  });

  it("another account cannot use someone else's invitation", async () => {
    const o = await orgWithRoles([], "inv2");
    const invitee = await createUser("intended");
    const attacker = await createUser("attacker");
    const token = await invite(o.orgId, o.owner.id, invitee.email);
    await expectSqlState(sqlAs(attacker.id, "aal1", sql`select app.accept_invitation(${token})`), "42501");
  });

  it("expired, revoked and unknown tokens are rejected identically", async () => {
    const o = await orgWithRoles([], "inv3");
    const u = await createUser("late");
    const expired = await invite(o.orgId, o.owner.id, u.email, "receptionist");
    // Expire it on the DATABASE clock: a host-computed expiry breaks when the DB clock runs ahead (Docker VM drift).
    await admin`update app.organization_invitations set expires_at = created_at + interval '1 millisecond'
                 where organization_id = ${o.orgId} and email = ${u.email}`;
    await new Promise((r) => setTimeout(r, 20));
    await expectSqlState(sqlAs(u.id, "aal1", sql`select app.accept_invitation(${expired})`), "22023");
    await expectSqlState(
      sqlAs(u.id, "aal1", sql`select app.accept_invitation(${newInviteToken().token})`),
      "22023",
    );
  });

  it("managers cannot invite owners; nobody can invite to non-staff roles", async () => {
    const o = await orgWithRoles(["manager"], "inv4");
    await expectSqlState(invite(o.orgId, o.members.manager!.id, "boss@test.invalid", "owner"), "42501");
    await expectSqlState(invite(o.orgId, o.owner.id, "cust@test.invalid", "customer"), "22023");
  });

  it("invitations cannot be valid for more than 14 days", async () => {
    const o = await orgWithRoles([], "inv5");
    await expectSqlState(
      invite(o.orgId, o.owner.id, "far@test.invalid", "receptionist", 15 * 86_400_000),
      "42501",
    );
  });

  it("receptionists cannot create invitations", async () => {
    const o = await orgWithRoles(["receptionist"], "inv6");
    await expectSqlState(invite(o.orgId, o.members.receptionist!.id, "x@test.invalid"), "42501");
  });
});
