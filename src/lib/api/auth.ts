import "server-only";
import { headers } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import { can, resolveStaff, type StaffActor } from "@/lib/auth/actor";
import { checkRateLimit } from "@/lib/security/rate-limit";
import type { Permission } from "@/modules/permissions/catalogue";
import { problem } from "./problem";

/**
 * Authenticate + authorize a REST request (session cookie, staff, aal2).
 * Mutations additionally require a same-origin `Origin` header (CSRF defence
 * for cookie-authenticated requests, docs/SECURITY.md §3) and are rate limited.
 */
export async function apiActor(
  request: NextRequest,
  permission: Permission,
): Promise<{ actor: StaffActor } | { response: NextResponse }> {
  const requestId = (await headers()).get("x-request-id") ?? undefined;
  const mutating = !["GET", "HEAD", "OPTIONS"].includes(request.method);

  if (mutating) {
    const origin = request.headers.get("origin");
    if (!origin || origin !== request.nextUrl.origin) {
      return {
        response: problem({ status: 403, code: "CSRF", title: "Cross-origin request refused.", requestId }),
      };
    }
  }

  const r = await resolveStaff();
  if (r.kind !== "ok") {
    if (r.kind === "sign-in") {
      return { response: problem({ status: 401, code: "UNAUTHENTICATED", title: "Sign in required.", requestId }) };
    }
    if (r.kind === "no-access") {
      return { response: problem({ status: 403, code: "FORBIDDEN", title: "No staff access.", requestId }) };
    }
    return {
      response: problem({ status: 403, code: "MFA_REQUIRED", title: "Two-factor verification required.", requestId }),
    };
  }
  if (!can(r.actor, permission)) {
    return {
      response: problem({ status: 403, code: "FORBIDDEN", title: `Missing permission ${permission}.`, requestId }),
    };
  }
  if (mutating && !(await checkRateLimit("mutation", r.actor.userId))) {
    return {
      response: problem({
        status: 429,
        code: "RATE_LIMITED",
        title: "Too many requests.",
        requestId,
        headers: { "retry-after": "60" },
      }),
    };
  }
  return { actor: r.actor };
}
