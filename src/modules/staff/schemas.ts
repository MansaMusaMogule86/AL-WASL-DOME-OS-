import { z } from "zod";
import { emailField, localeField } from "@/modules/authentication/schemas";

const reason = z.string().trim().min(3).max(500);
const roleKey = z.enum(["owner", "manager", "accountant", "receptionist", "operations", "marketing", "auditor"]);

export const inviteSchema = z.object({ locale: localeField, email: emailField, roleKey });
export const changeRoleSchema = z.object({ locale: localeField, memberId: z.string().uuid(), roleKey, reason });
export const setStatusSchema = z.object({
  locale: localeField,
  memberId: z.string().uuid(),
  status: z.enum(["active", "suspended"]),
  reason,
});
export const revokeSchema = z.object({ locale: localeField, invitationId: z.string().uuid() });

export type StaffActionState = {
  ok?: boolean;
  error?: "forbidden" | "validation" | "rateLimited" | "conflict" | "generic";
  fieldErrors?: Partial<Record<string, string>>;
  inviteUrl?: string;
};
