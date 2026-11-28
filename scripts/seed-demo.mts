/**
 * DEMONSTRATION data seed (P01-T16). Creates "DEMO Al Wasl Dome" (is_demo = true)
 * with one staff user per staff role. Passwords are generated randomly and
 * printed ONCE — nothing is hardcoded. Users still must enrol MFA on first sign-in.
 *
 * Safety: refuses to run against a non-local Supabase unless
 * DEMO_SEED_ALLOW_REMOTE=1 (never set this for production).
 *
 * Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (operator only), ADMIN_DATABASE_URL
 */
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { applyFacilityConfig, demoFacilityConfig } from "../src/modules/facilities/config";
import { STAFF_ROLES } from "../src/modules/permissions/catalogue";

const supabaseUrl = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const adminUrl = process.env.ADMIN_DATABASE_URL;
if (!supabaseUrl || !serviceKey || !adminUrl) {
  console.error("SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and ADMIN_DATABASE_URL are required.");
  process.exit(2);
}
const host = new URL(supabaseUrl).hostname;
if (!["localhost", "127.0.0.1"].includes(host) && process.env.DEMO_SEED_ALLOW_REMOTE !== "1") {
  console.error(`Refusing to seed demo data into non-local Supabase (${host}).`);
  process.exit(2);
}

const SLUG = "demo-al-wasl-dome";
const auth = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } }).auth.admin;
const sql = postgres(adminUrl, { max: 1, onnotice: () => {} });

function password() {
  // Meets the policy: upper, lower, digit, ≥12 chars.
  return `Demo-${randomBytes(9).toString("base64url")}a7Z`;
}

try {
  const [exists] = await sql`select id from app.organizations where slug = ${SLUG}`;
  if (exists && process.env.DEMO_RESET_PASSWORDS === "1") {
    // Local convenience (used by `pnpm local:setup`): new random passwords for the DEMO staff.
    const credentials: string[] = [];
    for (const role of STAFF_ROLES) {
      const email = `demo.${role}@example.com`;
      const [u] = await sql`select id from auth.users where email = ${email}`;
      if (!u) continue;
      const pw = password();
      const { error } = await auth.updateUserById(u.id as string, { password: pw });
      if (error) throw new Error(`reset ${email}: ${error.message}`);
      credentials.push(`${role.padEnd(12)} ${email}  ${pw}`);
    }
    console.log("DEMO organization already existed; passwords reset (shown once):\n" + credentials.join("\n"));
  } else if (exists) {
    console.log("Demo organization already exists; nothing to do.");
  } else {
    const credentials: string[] = [];
    const users: Record<string, string> = {};
    for (const role of STAFF_ROLES) {
      const email = `demo.${role}@example.com`;
      const pw = password();
      const { data, error } = await auth.createUser({
        email,
        password: pw,
        email_confirm: true,
        user_metadata: { full_name: `DEMO ${role[0]!.toUpperCase()}${role.slice(1)}` },
      });
      if (error || !data.user) throw new Error(`createUser ${email}: ${error?.message}`);
      users[role] = data.user.id;
      credentials.push(`${role.padEnd(12)} ${email}  ${pw}`);
    }
    const [org] = await sql`
      select app_private.bootstrap_organization(${SLUG}, 'DEMO Al Wasl Dome (demonstration data)',
             'DEMO Al Wasl Dome', 'الوصل دوم (تجريبي)', ${users.owner!}, true) as id`;
    // Reported (unconfirmed, B-02) layout with obviously fake DEMO prices.
    await applyFacilityConfig(sql, demoFacilityConfig(SLUG));
    for (const role of STAFF_ROLES.filter((r) => r !== "owner")) {
      await sql`insert into app.organization_members (organization_id, user_id, role_id, invited_by)
                select ${org!.id}, ${users[role]!}, id, ${users.owner!} from app.roles
                 where organization_id is null and key = ${role}`;
    }
    console.log("DEMO organization created. Credentials (shown once):\n" + credentials.join("\n"));
  }
} catch (e) {
  console.error(`Demo seed failed: ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  await sql.end();
}
