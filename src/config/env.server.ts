import "server-only";
import type { z } from "zod";
import { readServerEnv, serverEnvSchema } from "./env-check";

/**
 * Server-only environment. Validated lazily (first use) so `next build` does
 * not require runtime secrets. Never import this from client components —
 * the `server-only` import makes that a build error.
 */
const schema = serverEnvSchema; // shared with proxy.ts via env-check.ts

export type ServerEnv = z.infer<typeof schema>;

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  if (!cached) {
    const parsed = schema.safeParse(readServerEnv());
    if (!parsed.success) {
      const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
      throw new Error(`Invalid server environment: ${fields}`);
    }
    cached = parsed.data;
  }
  return cached;
}
