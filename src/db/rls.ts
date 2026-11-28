/**
 * Row-Level-Security transaction wrapper (D-004, verified in docs/spikes/phase-00).
 *
 * Every request-scoped database operation MUST run inside withRls(). It:
 *   1. opens a transaction on the app_server connection (which has NO table
 *      privileges of its own — D-020, fails closed),
 *   2. switches to the `authenticated` role for this transaction only,
 *   3. installs the server-verified JWT claims for RLS helper functions,
 *   4. tags the transaction with a request id (and optional audit reason).
 *
 * SET LOCAL / set_config(..., true) are transaction-scoped, so they are safe
 * with transaction-mode connection pooling.
 *
 * This module is framework-agnostic so DB tests can exercise it directly.
 */
import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "./schema";

export type Db = PostgresJsDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Claims taken ONLY from a JWT whose signature the server verified. */
export interface VerifiedClaims {
  sub: string;
  aal: "aal1" | "aal2";
  email?: string;
  session_id?: string;
}

export interface RlsContext {
  claims: VerifiedClaims;
  requestId: string;
  /** Stored on audit rows written in this transaction (required for overrides). */
  auditReason?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function withRls<T>(db: Db, ctx: RlsContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!UUID_RE.test(ctx.claims.sub)) {
    throw new Error("withRls: claims.sub must be a UUID");
  }
  if (ctx.claims.aal !== "aal1" && ctx.claims.aal !== "aal2") {
    throw new Error("withRls: invalid aal");
  }
  // Only the fields policies need; never forward raw tokens.
  const claims = JSON.stringify({
    sub: ctx.claims.sub,
    aal: ctx.claims.aal,
    role: "authenticated",
    ...(ctx.claims.email ? { email: ctx.claims.email } : {}),
    ...(ctx.claims.session_id ? { session_id: ctx.claims.session_id } : {}),
  });

  return db.transaction(async (tx) => {
    await tx.execute(sql`set local role authenticated`);
    await tx.execute(sql`select set_config('request.jwt.claims', ${claims}, true)`);
    await tx.execute(sql`select set_config('app.request_id', ${ctx.requestId.slice(0, 64)}, true)`);
    if (ctx.auditReason) {
      await tx.execute(sql`select set_config('app.audit_reason', ${ctx.auditReason.slice(0, 500)}, true)`);
    }
    return fn(tx);
  });
}
