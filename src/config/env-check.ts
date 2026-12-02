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
  /** D-063: Al Wasl Intelligence — OpenAI-compatible endpoint (OpenRouter by default). Without a key: "not connected". */
  AI_BASE_URL: opt(z.string().url()),
  AI_API_KEY: opt(z.string().min(10)),
  /** Ordered, comma-separated model ids: primary first, then fallbacks. */
  AI_MODELS: opt(z.string().min(2)),
  /** D-065: Stripe Checkout (sandbox keys; live keys need STRIPE_LIVE_AUTHORIZED=yes). */
  STRIPE_SECRET_KEY: opt(z.string().min(10)),
  STRIPE_WEBHOOK_SECRET: opt(z.string().min(10)),
  STRIPE_LIVE_AUTHORIZED: opt(z.string()),
  /** D-066: outbound messaging providers (off until configured and switched on per venue). */
  RESEND_API_KEY: opt(z.string().min(10)),
  MAIL_FROM: opt(z.string().min(3).max(200)),
  WHATSAPP_ACCESS_TOKEN: opt(z.string().min(10)),
  WHATSAPP_PHONE_NUMBER_ID: opt(z.string().regex(/^\d{5,30}$/)),
  WHATSAPP_API_VERSION: opt(z.string().regex(/^v\d{2}\.\d$/)),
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
    AI_BASE_URL: process.env.AI_BASE_URL,
    AI_API_KEY: process.env.AI_API_KEY,
    AI_MODELS: process.env.AI_MODELS,
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
    STRIPE_LIVE_AUTHORIZED: process.env.STRIPE_LIVE_AUTHORIZED,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    MAIL_FROM: process.env.MAIL_FROM,
    WHATSAPP_ACCESS_TOKEN: process.env.WHATSAPP_ACCESS_TOKEN,
    WHATSAPP_PHONE_NUMBER_ID: process.env.WHATSAPP_PHONE_NUMBER_ID,
    WHATSAPP_API_VERSION: process.env.WHATSAPP_API_VERSION,
    SENTRY_DSN: process.env.SENTRY_DSN,
    RATE_LIMIT_DISABLED: process.env.RATE_LIMIT_DISABLED,
  };
}

/** Names (never values) of settings that are missing or invalid. Empty array = configured. */
export function missingRequiredEnv(env: Record<string, string | undefined> = readServerEnv()): string[] {
  const parsed = serverEnvSchema.safeParse(env);
  return parsed.success ? [] : [...new Set(parsed.error.issues.map((i) => String(i.path[0])))];
}

/**
 * Supabase's pooler on port 5432 is SESSION mode: each client holds a database connection for its whole life and the
 * pool is capped (15 on small plans), so a few serverless instances exhaust it and every page waits for the connect
 * timeout, then fails (seen in production, 2026-11-30). This app requires TRANSACTION mode (port 6543, D-033).
 */
export function poolerModeProblem(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname.endsWith(".pooler.supabase.com") && (u.port === "" || u.port === "5432")) {
      return "DATABASE_URL uses the Supabase pooler in SESSION mode (port 5432). Use the TRANSACTION pooler (port 6543) — see D-033.";
    }
  } catch {
    /* not a URL: env validation reports it */
  }
  return null;
}
