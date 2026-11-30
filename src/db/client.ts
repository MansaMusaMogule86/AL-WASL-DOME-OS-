import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { poolerModeProblem } from "@/config/env-check";
import { serverEnv } from "@/config/env.server";
import * as schema from "./schema";
import type { Db } from "./rls";

/**
 * Single pooled connection per server instance, authenticated as `app_server`
 * (no table privileges; see src/db/rls.ts). Pooler compatibility (Supavisor,
 * transaction mode — verified in tests/db/pooling.test.ts):
 *  - `prepare: false`: no named prepared statements across pooled backends.
 *  - `max_pipeline: 1`: postgres.js pipelining of non-transaction queries makes
 *    Supavisor lose responses (queries hang once concurrency exceeds the pool).
 */
const globalForDb = globalThis as unknown as { __alwaslDb?: Db };

export function getDb(): Db {
  if (!globalForDb.__alwaslDb) {
    const problem = poolerModeProblem(serverEnv().DATABASE_URL);
    if (problem) console.error(`[db] ${problem}`);
    const client = postgres(serverEnv().DATABASE_URL, {
      prepare: false,
      max_pipeline: 1,
      max: 10,
      idle_timeout: 20,
      connect_timeout: 10,
    });
    globalForDb.__alwaslDb = drizzle(client, { schema });
  }
  return globalForDb.__alwaslDb;
}
