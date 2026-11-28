import { z } from "zod";
import { LOCALES } from "@/i18n/config";

export const localeField = z.enum(LOCALES).catch("en");
export const emailField = z.string().trim().toLowerCase().email().max(254);

/** Mirrors supabase/config.toml: ≥12 chars, lower + upper + digit. */
export const passwordField = z
  .string()
  .min(12)
  .max(128)
  .regex(/[a-z]/)
  .regex(/[A-Z]/)
  .regex(/[0-9]/);

export const signInSchema = z.object({
  locale: localeField,
  email: emailField,
  password: z.string().min(1).max(128),
  next: z.string().max(300).optional(),
});

export const resetRequestSchema = z.object({ locale: localeField, email: emailField });

export const updatePasswordSchema = z
  .object({ locale: localeField, password: passwordField, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "passwordsDontMatch" });

export const totpCodeSchema = z.object({
  locale: localeField,
  factorId: z.string().uuid(),
  code: z.string().trim().regex(/^\d{6}$/),
});

export const inviteTokenField = z.string().regex(/^[A-Za-z0-9_-]{32,128}$/);

export const inviteSignUpSchema = z.object({
  locale: localeField,
  token: inviteTokenField,
  fullName: z.string().trim().min(2).max(120),
  email: emailField,
  password: passwordField,
});

/** Result of every auth action: message keys, never raw provider errors. */
export type ActionState = {
  ok?: boolean;
  error?: string;
  fieldErrors?: Partial<Record<string, string>>;
  data?: Record<string, string>;
};
