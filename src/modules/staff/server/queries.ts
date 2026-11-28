import "server-only";
import { and, desc, eq, isNull, gt, lt, sql } from "drizzle-orm";
import { auditLogs, organizationInvitations, profiles, roles } from "@/db/schema";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";

export interface StaffMember {
  memberId: string;
  userId: string;
  fullName: string;
  email: string;
  roleId: string;
  roleKey: string;
  roleNameEn: string;
  roleNameAr: string;
  status: "active" | "suspended" | "removed";
  joinedAt: Date;
}

export async function listStaff(actor: StaffActor): Promise<StaffMember[]> {
  const rows = await asCurrentUser(actor.claims, (tx) =>
    tx.execute(sql`select * from app.staff_directory(${actor.organization.organizationId}::uuid)`),
  );
  return (rows as unknown as Record<string, unknown>[]).map((r) => ({
    memberId: String(r.member_id),
    userId: String(r.user_id),
    fullName: String(r.full_name ?? ""),
    email: String(r.email ?? ""),
    roleId: String(r.role_id),
    roleKey: String(r.role_key),
    roleNameEn: String(r.role_name_en),
    roleNameAr: String(r.role_name_ar),
    status: r.status as StaffMember["status"],
    joinedAt: new Date(String(r.joined_at)),
  }));
}

export async function listPendingInvitations(actor: StaffActor) {
  return asCurrentUser(actor.claims, (tx) =>
    tx
      .select({
        id: organizationInvitations.id,
        email: organizationInvitations.email,
        expiresAt: organizationInvitations.expiresAt,
        roleNameEn: roles.nameEn,
        roleNameAr: roles.nameAr,
      })
      .from(organizationInvitations)
      .innerJoin(roles, eq(roles.id, organizationInvitations.roleId))
      .where(
        and(
          eq(organizationInvitations.organizationId, actor.organization.organizationId),
          isNull(organizationInvitations.acceptedAt),
          isNull(organizationInvitations.revokedAt),
          gt(organizationInvitations.expiresAt, new Date()),
        ),
      )
      .orderBy(desc(organizationInvitations.createdAt)),
  );
}

/** Staff role templates the actor may assign (owner only with organization.ownership). */
export async function assignableRoles(actor: StaffActor) {
  const rows = await asCurrentUser(actor.claims, (tx) =>
    tx
      .select({ id: roles.id, key: roles.key, nameEn: roles.nameEn, nameAr: roles.nameAr })
      .from(roles)
      .where(and(isNull(roles.organizationId), eq(roles.isStaff, true))),
  );
  const order = ["owner", "manager", "accountant", "receptionist", "operations", "marketing", "auditor"];
  return rows
    .filter((r) => r.key !== "owner" || actor.permissions.has("organization.ownership"))
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
}

export const AUDIT_PAGE_SIZE = 50;

/** Keyset pagination over the append-only audit log (newest first). */
export async function listAuditLog(actor: StaffActor, before?: bigint) {
  return asCurrentUser(actor.claims, (tx) =>
    tx
      .select({
        id: auditLogs.id,
        occurredAt: auditLogs.occurredAt,
        actorUserId: auditLogs.actorUserId,
        actorType: auditLogs.actorType,
        actorName: profiles.fullName,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        reason: auditLogs.reason,
      })
      .from(auditLogs)
      // RLS on profiles hides names the viewer may not see; rows still show.
      .leftJoin(profiles, eq(profiles.id, auditLogs.actorUserId))
      .where(
        and(
          eq(auditLogs.organizationId, actor.organization.organizationId),
          before ? lt(auditLogs.id, before) : undefined,
        ),
      )
      .orderBy(desc(auditLogs.id))
      .limit(AUDIT_PAGE_SIZE + 1),
  );
}
