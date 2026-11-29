/**
 * Operator tool: load PRELIMINARY academy research into an organization's directory (D-045).
 * Idempotent; never creates contracts, reservations or invoices. Rows inherit the org's is_demo flag.
 *
 *   ADMIN_DATABASE_URL=… pnpm academies:import -- --org <slug> --file docs/research/academies.preliminary.json [--dry-run]
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import postgres from "postgres";
import { applyAcademyResearch } from "../src/modules/academies/research";
import { researchFile } from "../src/modules/academies/schemas";

const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== "--"),
  options: { file: { type: "string" }, org: { type: "string" }, "dry-run": { type: "boolean", default: false } },
});
if (!values.file || !values.org) {
  console.error("usage: pnpm academies:import -- --org <slug> --file <research.json> [--dry-run]");
  process.exit(2);
}

const parsed = researchFile.safeParse(JSON.parse(readFileSync(values.file, "utf8")));
if (!parsed.success) {
  console.error("Invalid research file:");
  for (const i of parsed.error.issues) console.error(`  ${i.path.join(".") || "(root)"}: ${i.message}`);
  process.exit(1);
}
console.log(`Valid: ${parsed.data.academies.length} academies, ${parsed.data.academies.reduce((n, a) => n + a.sources.length, 0)} sources`);
for (const a of parsed.data.academies) console.log(`  ${a.nameEn.padEnd(48)} ${a.relationshipStatus} / ${a.verificationStatus}`);
if (values["dry-run"]) process.exit(0);

const url = process.env.ADMIN_DATABASE_URL;
if (!url) {
  console.error("ADMIN_DATABASE_URL is required");
  process.exit(2);
}
const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
try {
  const r = await applyAcademyResearch(sql, values.org, parsed.data);
  console.log(`Organization ${r.organizationId}${r.isDemo ? " (DEMO — rows flagged is_demo)" : ""}`);
  console.log(`  created: ${r.created.length}  already present: ${r.existing.length}  new sources: ${r.sourcesAdded}`);
} catch (e) {
  console.error(`Import failed (nothing was written): ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  await sql.end();
}
