import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { serverEnv } from "@/config/env.server";
import * as schema from "./schema";
import type { Db } from "./rls";

/**
 * Single pooled connection per server instance, authenticated as `app_server`
 * (no table privileges; see src/db/rls.ts). `prepare: false` keeps it
 * compatible with Supabase's transaction-mode pooler.
 */
const globalForDb = globalThis as unknown as { __alwaslDb?: Db };

export function getDb(): Db {
  if (!globalForDb.__alwaslDb) {
    const client = postgres(serverEnv().DATABASE_URL, {
      prepare: false,
      max: 10,
      idle_timeout: 20,
      connect_timeout: 10,
    });
    globalForDb.__alwaslDb = drizzle(client, { schema });
  }
  return globalForDb.__alwaslDb;
}
