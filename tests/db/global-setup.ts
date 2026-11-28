/**
 * DB test global setup.
 *
 * Mode "fresh" (default): connects to TEST_DATABASE_ADMIN_URL (a throwaway
 * PostgreSQL — scripts/test-db.sh locally, a service container in CI), creates
 * a new database, applies the TEST-ONLY Supabase shim and every migration in
 * supabase/migrations in order.
 *
 * Mode "supabase": TEST_DATABASE_ADMIN_URL points at a running local Supabase
 * stack whose migrations were applied by the Supabase CLI. No shim is used.
 *
 * In both modes app_server is given a random test password so the tests
 * connect exactly like the application does.
 */
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    adminUrl: string;
    appUrl: string;
    mode: "fresh" | "supabase";
  }
}

const root = path.resolve(__dirname, "../..");

function withDatabase(url: string, db: string): string {
  const u = new URL(url);
  u.pathname = `/${db}`;
  return u.toString();
}

function withCredentials(url: string, user: string, password: string): string {
  const u = new URL(url);
  u.username = user;
  u.password = password;
  return u.toString();
}

export default async function setup(project: TestProject) {
  const baseUrl = process.env.TEST_DATABASE_ADMIN_URL;
  if (!baseUrl) {
    throw new Error(
      "TEST_DATABASE_ADMIN_URL is not set. Run `scripts/test-db.sh start` and export its URL, " +
        "or use `pnpm test:db` which does this for you.",
    );
  }
  const mode = process.env.TEST_DB_MODE === "supabase" ? "supabase" : "fresh";
  let adminUrl = baseUrl;
  let dbName: string | undefined;

  if (mode === "fresh") {
    dbName = `alwasl_test_${Date.now()}_${randomBytes(3).toString("hex")}`;
    const server = postgres(baseUrl, { max: 1, onnotice: () => {} });
    await server.unsafe(`create database ${dbName}`);
    await server.end();
    adminUrl = withDatabase(baseUrl, dbName);

    const db = postgres(adminUrl, { max: 1, onnotice: () => {} });
    await db.unsafe(readFileSync(path.join(root, "tests/db/supabase-shim.sql"), "utf8"));
    // TEST_MIGRATIONS_DIR: mutation testing only (proves the suite detects broken security).
    const dir = process.env.TEST_MIGRATIONS_DIR ?? path.join(root, "supabase/migrations");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      await db.unsafe(readFileSync(path.join(dir, file), "utf8"));
    }
    await db.end();
  }

  // TEST_APP_PASSWORD: fixed password for pooler runs (Supavisor caches the
  // verifier; a changed password is rejected until the pooler refreshes).
  const password = process.env.TEST_APP_PASSWORD ?? randomBytes(18).toString("base64url");
  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  await admin.unsafe(`alter role app_server with login password '${password}'`);
  await admin.end();

  project.provide("adminUrl", adminUrl);
  // TEST_APP_DATABASE_URL routes the app connection elsewhere (e.g. the Supabase
  // transaction-mode pooler) — the password placeholder {password} is filled in.
  const appUrl = process.env.TEST_APP_DATABASE_URL
    ? process.env.TEST_APP_DATABASE_URL.replace("{password}", password)
    : withCredentials(adminUrl, "app_server", password);
  project.provide("appUrl", appUrl);
  project.provide("mode", mode);

  return async () => {
    const cleanup = postgres(baseUrl, { max: 1, onnotice: () => {} });
    await cleanup.unsafe(`alter role app_server with nologin password null`);
    if (dbName) {
      await cleanup.unsafe(`drop database if exists ${dbName} with (force)`);
    }
    await cleanup.end();
  };
}
