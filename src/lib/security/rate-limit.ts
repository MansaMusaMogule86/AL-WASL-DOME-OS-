import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { serverEnv } from "@/config/env.server";

/**
 * Rate limiting (docs/SECURITY.md §1). Upstash when configured; if Upstash is
 * unreachable or not configured, a per-instance in-memory sliding window keeps
 * a best-effort limit (logged). RATE_LIMIT_DISABLED=1 is for local/E2E only.
 * Supabase Auth applies its own limits in addition.
 */
export type LimitName = "sign-in" | "password-reset" | "mfa" | "invite-accept" | "mutation" | "ai";

const RULES: Record<LimitName, { limit: number; windowSec: number }> = {
  "sign-in": { limit: 5, windowSec: 60 },
  "password-reset": { limit: 3, windowSec: 300 },
  mfa: { limit: 6, windowSec: 60 },
  "invite-accept": { limit: 10, windowSec: 300 },
  mutation: { limit: 60, windowSec: 60 },
  /** D-062: Al Wasl Intelligence messages per user. */
  ai: { limit: 20, windowSec: 60 },
};

const memory = new Map<string, number[]>();

function memoryLimit(key: string, limit: number, windowSec: number): boolean {
  const now = Date.now();
  const hits = (memory.get(key) ?? []).filter((t) => now - t < windowSec * 1000);
  if (hits.length >= limit) {
    memory.set(key, hits);
    return false;
  }
  hits.push(now);
  memory.set(key, hits);
  if (memory.size > 10_000) memory.clear(); // bound memory use
  return true;
}

const limiters = new Map<LimitName, Ratelimit>();

function upstash(name: LimitName): Ratelimit | null {
  const env = serverEnv();
  if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) return null;
  let rl = limiters.get(name);
  if (!rl) {
    const { limit, windowSec } = RULES[name];
    rl = new Ratelimit({
      redis: new Redis({ url: env.UPSTASH_REDIS_REST_URL, token: env.UPSTASH_REDIS_REST_TOKEN }),
      limiter: Ratelimit.slidingWindow(limit, `${windowSec} s`),
      prefix: `alwasl:rl:${name}`,
      timeout: 1500,
    });
    limiters.set(name, rl);
  }
  return rl;
}

/** Returns true when the request may proceed. `key` must not contain raw secrets. */
export async function checkRateLimit(name: LimitName, key: string): Promise<boolean> {
  if (serverEnv().RATE_LIMIT_DISABLED === "1") return true;
  const { limit, windowSec } = RULES[name];
  const rl = upstash(name);
  if (rl) {
    try {
      const { success } = await rl.limit(key);
      return success;
    } catch (err) {
      console.error("[rate-limit] upstash unavailable, using in-memory fallback", (err as Error).message);
    }
  }
  return memoryLimit(`${name}:${key}`, limit, windowSec);
}

export function clientIp(h: Headers): string {
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}
