import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { missingRequiredEnv } from "@/config/env-check";
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, negotiateLocale, splitLocale } from "@/i18n/config";
import { buildCsp, generateNonce, STATIC_SECURITY_HEADERS } from "@/lib/security/csp";

/**
 * Runs before every page request:
 *  1. Locale prefix negotiation (/ → /en or /ar).
 *  2. Per-request CSP nonce (D-025) + security headers + request id.
 *  3. Supabase session refresh (cookie rotation). This is NOT an authorization
 *     boundary — every page/action re-verifies via requireStaff()/authorize().
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const { locale, rest } = splitLocale(pathname);

  if (!locale) {
    const cookieLocale = request.cookies.get(LOCALE_COOKIE)?.value;
    const target = isLocale(cookieLocale) ? cookieLocale : negotiateLocale(request.headers.get("accept-language"));
    const url = request.nextUrl.clone();
    url.pathname = `/${target ?? DEFAULT_LOCALE}${pathname === "/" ? "" : pathname}`;
    url.search = search;
    return withSecurityHeaders(NextResponse.redirect(url), null);
  }

  // Not configured (e.g. `pnpm dev` without .env.local): explain instead of crashing.
  // Only the setup page stays reachable (there is no public home page — `/{locale}` routes to sign-in).
  const badEnv = rest === "/setup" ? [] : missingRequiredEnv();
  if (badEnv.length > 0) {
    // Names only (never values), so the hosting logs say exactly which setting to fix.
    console.error("[config] missing or invalid server environment:", badEnv.join(", "));
    const url = request.nextUrl.clone();
    url.pathname = `/${locale}/setup`;
    url.search = "";
    return withSecurityHeaders(NextResponse.redirect(url), null);
  }

  const nonce = generateNonce();
  const isDev = process.env.NODE_ENV === "development";
  const csp = buildCsp({
    nonce,
    isDev,
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    sentryIngest: process.env.NEXT_PUBLIC_SENTRY_DSN,
  });
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  // Session refresh: collect rotated cookies, apply to request + response.
  const rotated: { name: string; value: string; options: Record<string, unknown> }[] = [];
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (supabaseUrl && supabaseKey && request.cookies.getAll().some((c) => c.name.startsWith("sb-"))) {
    const supabase = createServerClient(supabaseUrl, supabaseKey, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet) => {
          for (const c of toSet) {
            request.cookies.set(c.name, c.value);
            rotated.push(c as (typeof rotated)[number]);
          }
        },
      },
    });
    try {
      await supabase.auth.getClaims();
    } catch {
      // Auth service unreachable: continue; pages will treat the user as signed out.
    }
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);
  requestHeaders.set("x-request-id", requestId);
  requestHeaders.set("x-locale", locale);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  for (const c of rotated) response.cookies.set(c.name, c.value, c.options);
  response.headers.set("x-request-id", requestId);
  return withSecurityHeaders(response, csp);
}

function withSecurityHeaders(response: NextResponse, csp: string | null) {
  for (const [k, v] of Object.entries(STATIC_SECURITY_HEADERS)) response.headers.set(k, v);
  if (csp) response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  // Everything except API routes, Next internals and files with an extension.
  matcher: ["/((?!api/|_next/static|_next/image|.*\\.[\\w]+$).*)"],
};
