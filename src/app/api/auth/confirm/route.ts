import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { safeNextPath } from "@/lib/auth/gate";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Email link handler (password recovery / email confirmation) using the
 * token-hash flow. Only same-origin app paths are allowed as `next`.
 * Supabase email templates must point here (see docs/SECURITY.md).
 */
const ALLOWED: EmailOtpType[] = ["recovery", "signup", "invite", "email", "email_change"];

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const rawNext = url.searchParams.get("next");
  const locale = rawNext?.startsWith("/ar/") ? "ar" : "en";
  // update-password is a valid target only for recovery links.
  const next =
    type === "recovery" && rawNext === `/${locale}/update-password` ? rawNext : safeNextPath(rawNext, locale);

  if (tokenHash && type && ALLOWED.includes(type)) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
  }
  return NextResponse.redirect(new URL(`/${locale}/sign-in`, url.origin));
}
