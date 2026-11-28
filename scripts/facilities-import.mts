/**
 * Operator tool: load a facility layout (units, resources, hours, pricing) for an
 * organization from a JSON file validated by src/modules/facilities/config.ts.
 * Real configurations require confirmedBy/confirmedOn (client sign-off, B-02) and
 * explicit prices. One transaction; refuses if the organization already has facilities.
 *
 *   ADMIN_DATABASE_URL=… pnpm facilities:import -- --file config.json [--dry-run]
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import postgres from "postgres";
import { applyFacilityConfig, facilityConfigSchema } from "../src/modules/facilities/config";

const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== "--"),
  options: { file: { type: "string" }, "dry-run": { type: "boolean", default: false } },
});
if (!values.file) {
  console.error("usage: pnpm facilities:import -- --file <config.json> [--dry-run]");
  process.exit(2);
}

const parsed = facilityConfigSchema.safeParse(JSON.parse(readFileSync(values.file, "utf8")));
if (!parsed.success) {
  console.error("Invalid configuration:");
  for (const i of parsed.error.issues) console.error(`  ${i.path.join(".") || "(root)"}: ${i.message}`);
  process.exit(1);
}
const c = parsed.data;
const resources = c.facilities.flatMap((f) => f.resources);
console.log(
  `Valid: ${c.units.length} units, ${c.facilities.length} facilities, ${resources.length} resources, ` +
    `${c.pricing.length} pricing rules, ${c.isDemo ? "DEMO" : `REAL (confirmed by ${c.confirmedBy} on ${c.confirmedOn})`}`,
);
for (const r of resources) console.log(`  ${r.code.padEnd(12)} → ${r.units.join(", ")}  (${r.status})`);
if (values["dry-run"]) process.exit(0);

const url = process.env.ADMIN_DATABASE_URL;
if (!url) {
  console.error("ADMIN_DATABASE_URL is required");
  process.exit(2);
}
const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  const result = await applyFacilityConfig(sql, c);
  console.log(`Imported into organization ${result.organizationId}: ${result.units} units, ${result.resources} resources.`);
} catch (e) {
  console.error(`Import failed (nothing was written): ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  await sql.end();
}
