import "server-only";
import { z } from "zod";

/**
 * Server-only environment. Validated lazily (first use) so `next build` does
 * not require runtime secrets. Never import this from client components —
 * the `server-only` import makes that a build error.
 */
const schema = z.object({
  DATABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20),
  UPSTASH_REDIS_REST_URL: z.string().url().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().min(10).optional(),
  SENTRY_DSN: z.string().url().optional(),
  /** Set to "1" only in local/E2E environments without Redis. */
  RATE_LIMIT_DISABLED: z.enum(["0", "1"]).optional(),
});

export type ServerEnv = z.infer<typeof schema>;

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
      throw new Error(`Invalid server environment: ${fields}`);
    }
    cached = parsed.data;
  }
  return cached;
}
