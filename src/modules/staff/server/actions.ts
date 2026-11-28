"use server";

import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { organizationInvitations, organizationMembers, roles } from "@/db/schema";
import { asCurrentUser, authorize } from "@/lib/auth/actor";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { changeRoleSchema, inviteSchema, revokeSchema, setStatusSchema, type StaffActionState } from "../schemas";

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function pgCode(e: unknown): string | undefined {
  const err = e as { code?: string; cause?: { code?: string } };
  return err.cause?.code ?? err.code;
}

function mapDbError(e: unknown): StaffActionState {
  const code = pgCode(e);
  if (code === "42501") return { error: "forbidden" };
  if (code === "23505" || code === "23514") return { error: "conflict" };
  if (code === "22023") return { error: "validation" };
  console.error("[staff] unexpected database error", code);
  return { error: "generic" };
}

async function systemRoleId(tx: Parameters<Parameters<typeof asCurrentUser>[1]>[0], key: string) {
  const [row] = await tx
    .select({ id: roles.id })
    .from(roles)
    .where(and(isNull(roles.organizationId), eq(roles.key, key)));
  return row?.id;
}

export async function inviteStaffAction(_prev: StaffActionState, form: FormData): Promise<StaffActionState> {
  const parsed = inviteSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "validation", fieldErrors: { email: "invalid" } };
  const { locale, email, roleKey } = parsed.data;
  const actor = await authorize(locale, "staff.manage");
  if (!(await checkRateLimit("mutation", actor.userId))) return { error: "rateLimited" };

  // 256-bit token shown once; only its SHA-256 is stored (D-021).
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest();
  try {
    await asCurrentUser(actor.claims, async (tx) => {
      const roleId = await systemRoleId(tx, roleKey);
      if (!roleId) throw Object.assign(new Error("unknown role"), { code: "22023" });
      await tx.insert(organizationInvitations).values({
        organizationId: actor.organization.organizationId,
        email,
        roleId,
        tokenHash,
        invitedBy: actor.userId,
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      } as typeof organizationInvitations.$inferInsert);
    });
  } catch (e) {
    return mapDbError(e);
  }
  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  revalidatePath(`/${locale}/app/staff`);
  return { ok: true, inviteUrl: `${origin}/${locale}/invite/${token}` };
}

export async function changeRoleAction(_prev: StaffActionState, form: FormData): Promise<StaffActionState> {
  const parsed = changeRoleSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "validation", fieldErrors: { reason: "required" } };
  const { locale, memberId, roleKey, reason } = parsed.data;
  const actor = await authorize(locale, "staff.manage");
  try {
    const updated = await asCurrentUser(
      actor.claims,
      async (tx) => {
        const roleId = await systemRoleId(tx, roleKey);
        if (!roleId) throw Object.assign(new Error("unknown role"), { code: "22023" });
        return tx
          .update(organizationMembers)
          .set({ roleId })
          .where(
            and(
              eq(organizationMembers.id, memberId),
              eq(organizationMembers.organizationId, actor.organization.organizationId),
            ),
          )
          .returning({ id: organizationMembers.id });
      },
      reason,
    );
    if (updated.length === 0) return { error: "forbidden" };
  } catch (e) {
    return mapDbError(e);
  }
  revalidatePath(`/${locale}/app/staff`);
  return { ok: true };
}

export async function setMemberStatusAction(_prev: StaffActionState, form: FormData): Promise<StaffActionState> {
  const parsed = setStatusSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "validation", fieldErrors: { reason: "required" } };
  const { locale, memberId, status, reason } = parsed.data;
  const actor = await authorize(locale, "staff.manage");
  try {
    const updated = await asCurrentUser(
      actor.claims,
      (tx) =>
        tx
          .update(organizationMembers)
          .set({ status })
          .where(
            and(
              eq(organizationMembers.id, memberId),
              eq(organizationMembers.organizationId, actor.organization.organizationId),
            ),
          )
          .returning({ id: organizationMembers.id }),
      reason,
    );
    if (updated.length === 0) return { error: "forbidden" };
  } catch (e) {
    return mapDbError(e);
  }
  revalidatePath(`/${locale}/app/staff`);
  return { ok: true };
}

export async function revokeInvitationAction(_prev: StaffActionState, form: FormData): Promise<StaffActionState> {
  const parsed = revokeSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "validation" };
  const { locale, invitationId } = parsed.data;
  const actor = await authorize(locale, "staff.manage");
  try {
    await asCurrentUser(actor.claims, (tx) =>
      tx
        .update(organizationInvitations)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(organizationInvitations.id, invitationId),
            eq(organizationInvitations.organizationId, actor.organization.organizationId),
            isNull(organizationInvitations.acceptedAt),
          ),
        ),
    );
  } catch (e) {
    return mapDbError(e);
  }
  revalidatePath(`/${locale}/app/staff`);
  return { ok: true };
}
