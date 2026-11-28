"use server";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { asCurrentUser, getMemberships, getVerifiedClaims } from "@/lib/auth/actor";
import { safeNextPath } from "@/lib/auth/gate";
import { checkRateLimit, clientIp } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  inviteSignUpSchema,
  inviteTokenField,
  localeField,
  resetRequestSchema,
  signInSchema,
  totpCodeSchema,
  updatePasswordSchema,
  type ActionState,
} from "./schemas";

const hashKey = (v: string) => createHash("sha256").update(v).digest("hex").slice(0, 32);

function fieldErrors(issues: { path: PropertyKey[]; message: string }[]) {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const k = String(i.path[0] ?? "form");
    out[k] ??= i.message === "passwordsDontMatch" ? "passwordsDontMatch" : "invalid";
  }
  return out;
}

// ------------------------------------------------------------------ sign in
export async function signInAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const parsed = signInSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "invalidCredentials" };
  const { email, password, locale, next } = parsed.data;

  const ip = clientIp(await headers());
  if (!(await checkRateLimit("sign-in", `${ip}:${hashKey(email)}`))) return { error: "rateLimited" };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  // Same message for unknown email and wrong password (no account enumeration).
  if (error) return { error: error.status === 429 ? "rateLimited" : "invalidCredentials" };
  redirect(safeNextPath(next, locale));
}

export async function signOutAction(form: FormData): Promise<void> {
  const locale = localeField.parse(form.get("locale"));
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect(`/${locale}/sign-in`);
}

// ------------------------------------------------------------ password reset
export async function requestPasswordResetAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const parsed = resetRequestSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { fieldErrors: { email: "invalid" } };
  const { email, locale } = parsed.data;
  const h = await headers();
  if (!(await checkRateLimit("password-reset", `${clientIp(h)}:${hashKey(email)}`))) {
    return { error: "rateLimited" };
  }
  const origin = h.get("origin") ?? "";
  const supabase = await createSupabaseServerClient();
  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/api/auth/confirm?next=/${locale}/update-password`,
  });
  // Always report success: never reveal whether the account exists.
  return { ok: true };
}

export async function updatePasswordAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const parsed = updatePasswordSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error.issues) };
  const claims = await getVerifiedClaims();
  if (!claims) redirect(`/${parsed.data.locale}/sign-in`);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return { error: error.code === "weak_password" ? "weakPassword" : "genericError" };
  redirect(`/${parsed.data.locale}/app`);
}

// ---------------------------------------------------------------------- MFA
export async function enrollTotpAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const locale = localeField.parse(form.get("locale"));
  const claims = await getVerifiedClaims();
  if (!claims) redirect(`/${locale}/sign-in`);
  const supabase = await createSupabaseServerClient();

  // Remove abandoned, unverified factors so enrolment can be retried cleanly.
  const { data: factors } = await supabase.auth.mfa.listFactors();
  for (const f of factors?.all ?? []) {
    if (f.factor_type === "totp" && f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }

  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "Al Wasl Dome OS" });
  if (error || !data) return { error: "genericError" };
  return { ok: true, data: { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret } };
}

export async function verifyTotpAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const parsed = totpCodeSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { fieldErrors: { code: "invalidCode" } };
  const { factorId, code, locale } = parsed.data;
  const claims = await getVerifiedClaims();
  if (!claims) redirect(`/${locale}/sign-in`);
  if (!(await checkRateLimit("mfa", claims.sub))) return { error: "rateLimited" };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) return { fieldErrors: { code: "invalidCode" } };

  // Session is now aal2. Record the sign-in in each staff organization's audit log.
  const upgraded = await getFreshClaims();
  if (upgraded?.aal === "aal2") {
    for (const m of (await getMemberships(upgraded)).filter((x) => x.isStaff)) {
      await asCurrentUser(upgraded, (tx) =>
        tx.execute(
          sql`select app.log_event(${m.organizationId}::uuid, 'auth.signed_in_mfa', 'profile', ${upgraded.sub}, null)`,
        ),
      );
    }
  }
  redirect(`/${locale}/app`);
}

/** getVerifiedClaims() is memoised per request; after MFA the token changed. */
async function getFreshClaims() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getClaims();
  const c = data?.claims;
  if (!c) return null;
  const aal: string = c.aal;
  if (aal !== "aal1" && aal !== "aal2") return null;
  return { sub: c.sub, aal, email: c.email, session_id: c.session_id } as const;
}

// --------------------------------------------------------------- invitations
export async function inviteSignUpAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const parsed = inviteSignUpSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error.issues) };
  const { email, password, fullName, locale, token } = parsed.data;
  if (!(await checkRateLimit("invite-accept", `${clientIp(await headers())}`))) return { error: "rateLimited" };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName, locale } },
  });
  if (error) return { error: error.code === "weak_password" ? "weakPassword" : "genericError" };
  if (!data.session) {
    // Email confirmation is enabled: the user confirms, signs in, returns here.
    return { ok: true, data: { confirmEmail: "1" } };
  }
  redirect(`/${locale}/invite/${token}`);
}

export async function acceptInviteAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const locale = localeField.parse(form.get("locale"));
  const token = inviteTokenField.safeParse(form.get("token"));
  if (!token.success) return { error: "invalid" };
  const claims = await getVerifiedClaims();
  if (!claims) redirect(`/${locale}/sign-in?next=/${locale}/invite/${token.data}`);
  if (!(await checkRateLimit("invite-accept", claims.sub))) return { error: "rateLimited" };
  try {
    await asCurrentUser(claims, (tx) => tx.execute(sql`select app.accept_invitation(${token.data})`));
  } catch (e) {
    const code = (e as { code?: string; cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
    if (code === "42501") return { error: "wrongAccount" };
    if (code === "23505") return { error: "alreadyMember" };
    return { error: "invalid" };
  }
  redirect(`/${locale}/app`);
}
