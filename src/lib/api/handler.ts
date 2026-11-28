import "server-only";
import type { NextRequest, NextResponse } from "next/server";
import type { z } from "zod";
import type { StaffActor } from "@/lib/auth/actor";
import { mapDbError } from "@/modules/bookings/errors";
import { idempotencyKeyHeader, issues } from "@/modules/bookings/schemas";
import type { Permission } from "@/modules/permissions/catalogue";
import { apiActor } from "./auth";
import { problem } from "./problem";

type Ctx = { actor: StaffActor; request: NextRequest };

/**
 * Wraps a REST handler: authorization, error mapping (database SQLSTATE →
 * problem+json; never raw messages), request id propagation.
 */
export async function handle(
  request: NextRequest,
  permission: Permission,
  fn: (ctx: Ctx) => Promise<NextResponse>,
): Promise<NextResponse> {
  const auth = await apiActor(request, permission);
  if ("response" in auth) return auth.response;
  try {
    return await fn({ actor: auth.actor, request });
  } catch (e) {
    const err = mapDbError(e);
    if (err.status >= 500) console.error("[api] unexpected error", auth.actor.requestId, (e as Error).message);
    return problem({ ...err, requestId: auth.actor.requestId });
  }
}

export async function parseJson<S extends z.ZodType>(
  request: NextRequest,
  schema: S,
): Promise<{ data: z.infer<S> } | { response: NextResponse }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { response: problem({ status: 400, code: "INVALID_JSON", title: "Request body must be JSON." }) };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      response: problem({
        status: 422,
        code: "VALIDATION_FAILED",
        title: "The request is invalid.",
        errors: issues(parsed.error),
      }),
    };
  }
  return { data: parsed.data };
}

export function parseQuery<S extends z.ZodType>(
  request: NextRequest,
  schema: S,
): { data: z.infer<S> } | { response: NextResponse } {
  const parsed = schema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) {
    return {
      response: problem({
        status: 422,
        code: "VALIDATION_FAILED",
        title: "The query is invalid.",
        errors: issues(parsed.error),
      }),
    };
  }
  return { data: parsed.data };
}

/** Idempotency-Key is required on POSTs that create bookings (docs/API_CONTRACTS.md). */
export function idempotencyKey(request: NextRequest): { key: string } | { response: NextResponse } {
  const parsed = idempotencyKeyHeader.safeParse(request.headers.get("idempotency-key"));
  if (!parsed.success) {
    return {
      response: problem({
        status: 400,
        code: "IDEMPOTENCY_KEY_REQUIRED",
        title: "A valid Idempotency-Key header (8–128 characters) is required.",
      }),
    };
  }
  return { key: parsed.data };
}
