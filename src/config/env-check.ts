import { z } from "zod";

/**
 * Server environment rules, shared by proxy.ts (redirect to the "Setup required" page) and
 * src/config/env.server.ts (typed access). One schema, so a value the server would reject can never
 * slip past the proxy and crash a page with an opaque error.
 *
 * Hosting dashboards often store optional variables as empty strings and pasted values with stray
 * whitespace/newlines: blanks count as "not set" and values are trimmed.
 */
const clean = (v: unknown) => (typeof v === "string" ? (v.trim() === "" ? undefined : v.trim()) : v);
const req = <T extends z.ZodTypeAny>(s: T) => z.preprocess(clean, s);
const opt = <T extends z.ZodTypeAny>(s: T) => z.preprocess(clean, s.optional());

export const serverEnvSchema = z.object({
  DATABASE_URL: req(z.string().url()),
  NEXT_PUBLIC_SUPABASE_URL: req(z.string().url()),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: req(z.string().min(20)),
  UPSTASH_REDIS_REST_URL: opt(z.string().url()),
  UPSTASH_REDIS_REST_TOKEN: opt(z.string().min(10)),
  SENTRY_DSN: opt(z.string().url()),
  /** Set to "1" only in local/E2E environments without Redis. */
  RATE_LIMIT_DISABLED: opt(z.enum(["0", "1"])),
});

/** Explicit property access keeps NEXT_PUBLIC_* inlining working. */
export function readServerEnv(): Record<string, string | undefined> {
  return {
    DATABASE_URL: process.env.DATABASE_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
    SENTRY_DSN: process.env.SENTRY_DSN,
    RATE_LIMIT_DISABLED: process.env.RATE_LIMIT_DISABLED,
  };
}

/** Names (never values) of settings that are missing or invalid. Empty array = configured. */
export function missingRequiredEnv(env: Record<string, string | undefined> = readServerEnv()): string[] {
  const parsed = serverEnvSchema.safeParse(env);
  return parsed.success ? [] : [...new Set(parsed.error.issues.map((i) => String(i.path[0])))];
}
