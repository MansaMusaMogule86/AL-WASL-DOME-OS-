/** Server environment rules shared by proxy.ts and serverEnv(): misconfiguration must redirect to /setup, not crash. */
import { describe, expect, it } from "vitest";
import { missingRequiredEnv, serverEnvSchema } from "@/config/env-check";

const ok = {
  DATABASE_URL: "postgresql://user:pass@db.example.com:6543/postgres",
  NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "x".repeat(40),
};

describe("server environment check", () => {
  it("accepts a valid minimal configuration", () => {
    expect(missingRequiredEnv(ok)).toEqual([]);
  });
  it("treats empty optional variables as unset (hosting dashboards store blanks)", () => {
    expect(missingRequiredEnv({ ...ok, UPSTASH_REDIS_REST_URL: "", SENTRY_DSN: "  ", RATE_LIMIT_DISABLED: "" })).toEqual([]);
  });
  it("trims pasted values with stray whitespace or newlines", () => {
    const env = { ...ok, NEXT_PUBLIC_SUPABASE_URL: " https://abc.supabase.co\n", DATABASE_URL: `${ok.DATABASE_URL}\n` };
    expect(missingRequiredEnv(env)).toEqual([]);
    expect(serverEnvSchema.parse(env).NEXT_PUBLIC_SUPABASE_URL).toBe("https://abc.supabase.co");
  });
  it("reports missing and invalid settings by name only", () => {
    expect(missingRequiredEnv({ ...ok, DATABASE_URL: undefined })).toEqual(["DATABASE_URL"]);
    const bad = missingRequiredEnv({ ...ok, RATE_LIMIT_DISABLED: "true", UPSTASH_REDIS_REST_URL: "not a url", NEXT_PUBLIC_SUPABASE_ANON_KEY: "short" });
    expect(bad.sort()).toEqual(["NEXT_PUBLIC_SUPABASE_ANON_KEY", "RATE_LIMIT_DISABLED", "UPSTASH_REDIS_REST_URL"]);
    expect(bad.join(" ")).not.toContain("short");
  });
});
