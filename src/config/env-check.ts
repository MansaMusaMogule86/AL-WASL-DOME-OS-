/**
 * Which required settings are missing (names only — never values). Used by
 * proxy.ts to send users to the "Setup required" page instead of a server crash
 * when the app is started without configuration (e.g. `pnpm dev` with no .env.local).
 * Explicit property access keeps NEXT_PUBLIC_* inlining working.
 */
export function missingRequiredEnv(): string[] {
  const present: Record<string, string | undefined> = {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    DATABASE_URL: process.env.DATABASE_URL,
  };
  return Object.entries(present)
    .filter(([, v]) => !v || v.trim() === "")
    .map(([k]) => k);
}
