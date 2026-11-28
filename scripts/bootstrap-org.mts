/**
 * Operator tool: create an organization and make an EXISTING auth user its
 * owner. Requires a privileged connection (ADMIN_DATABASE_URL). Never part of
 * the app runtime. Creates REAL (non-demo) data — run only with authorization.
 *
 * Usage:
 *   ADMIN_DATABASE_URL=... pnpm org:bootstrap -- --slug al-wasl-dome \
 *     --legal "<legal name>" --name-en "Al Wasl Dome" --name-ar "الوصل دوم" --owner-email owner@example.com
 */
import { parseArgs } from "node:util";
import postgres from "postgres";

// pnpm forwards a literal "--" separator; drop it so flags are parsed as options.
const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== "--"),
  options: {
    slug: { type: "string" },
    legal: { type: "string" },
    "name-en": { type: "string" },
    "name-ar": { type: "string" },
    "owner-email": { type: "string" },
  },
});

const url = process.env.ADMIN_DATABASE_URL;
const missing = ["slug", "legal", "name-en", "name-ar", "owner-email"].filter((k) => !values[k as keyof typeof values]);
if (!url || missing.length) {
  console.error(`Missing ${!url ? "ADMIN_DATABASE_URL " : ""}${missing.map((m) => `--${m}`).join(" ")}`);
  process.exit(2);
}

const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  const [user] = await sql`select id from auth.users where lower(email) = lower(${values["owner-email"]!})`;
  if (!user) throw new Error("owner must sign up first (no auth user with that email)");
  const [existing] = await sql`select id from app.organizations where slug = ${values.slug!}`;
  if (existing) throw new Error(`organization '${values.slug}' already exists`);
  const [row] = await sql`
    select app_private.bootstrap_organization(${values.slug!}, ${values.legal!}, ${values["name-en"]!},
                                              ${values["name-ar"]!}, ${user.id}, false) as id`;
  console.log(`Created organization ${values.slug} (${row!.id}); owner ${values["owner-email"]}.`);
} catch (e) {
  console.error(`Bootstrap failed: ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  await sql.end();
}
