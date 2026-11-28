/**
 * Static security invariants read from the system catalogue. These catch
 * regressions that behavioural tests cannot observe (e.g. FORCE ROW LEVEL
 * SECURITY only changes behaviour for the table owner, which the app never is).
 * Added after mutation testing showed a removed FORCE went undetected.
 */
import { describe, expect, it } from "vitest";
import { admin } from "./helpers";

describe("catalogue security invariants", () => {
  it("every app table has RLS enabled AND forced", async () => {
    const rows = await admin`
      select c.relname, c.relrowsecurity as enabled, c.relforcerowsecurity as forced
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'app' and c.relkind in ('r','p') order by 1`;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((r) => !r.enabled || !r.forced).map((r) => r.relname)).toEqual([]);
  });

  it("every app table has at least one policy", async () => {
    const rows = await admin`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'app' and c.relkind = 'r'
         and not exists (select 1 from pg_policies p where p.schemaname = 'app' and p.tablename = c.relname)`;
    expect(rows.map((r) => r.relname)).toEqual([]);
  });

  it("anon has no privileges on app tables", async () => {
    const rows = await admin`
      select table_name, privilege_type from information_schema.role_table_grants
       where table_schema = 'app' and grantee = 'anon'`;
    expect(rows).toEqual([]);
  });

  it("no role used by the application can DELETE or TRUNCATE app tables", async () => {
    const rows = await admin`
      select table_name, grantee, privilege_type from information_schema.role_table_grants
       where table_schema = 'app' and grantee in ('authenticated','anon','app_server','public')
         and privilege_type in ('DELETE','TRUNCATE')`;
    expect(rows).toEqual([]);
  });

  it("app_server holds no direct table privileges and does not inherit", async () => {
    const grants = await admin`
      select table_name from information_schema.role_table_grants
       where table_schema = 'app' and grantee = 'app_server'`;
    expect(grants).toEqual([]);
    const [role] = await admin`select rolinherit, rolbypassrls, rolsuper from pg_roles where rolname = 'app_server'`;
    expect(role).toEqual({ rolinherit: false, rolbypassrls: false, rolsuper: false });
  });

  it("SECURITY DEFINER functions pin search_path", async () => {
    const rows = await admin`
      select n.nspname || '.' || p.proname as fn
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('app','app_private') and p.prosecdef
         and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`;
    expect(rows.map((r) => r.fn)).toEqual([]);
  });

  it("app schema is not exposed through the Supabase Data API config", async () => {
    const { readFileSync } = await import("node:fs");
    const toml = readFileSync("supabase/config.toml", "utf8");
    const line = toml.split("\n").find((l) => l.startsWith("schemas = "));
    expect(line).toBeDefined();
    expect(line).not.toMatch(/"app"|"app_private"/);
  });
});
