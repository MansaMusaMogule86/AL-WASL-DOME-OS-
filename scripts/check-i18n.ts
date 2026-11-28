/**
 * AC7: message catalogue parity. Every key must exist in every locale, values
 * must be non-empty strings, and ICU placeholders must match across locales.
 * Exit code 1 on any problem (used in CI).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { LOCALES } from "../src/i18n/config";

type Tree = { [k: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out.set(key, v);
    else for (const [kk, vv] of flatten(v, key)) out.set(kk, vv);
  }
  return out;
}

/** Top-level ICU argument names, e.g. "{count, plural, ...}" → "count". */
function placeholders(message: string): string[] {
  const names = new Set<string>();
  let depth = 0;
  for (let i = 0; i < message.length; i++) {
    if (message[i] === "{") {
      if (depth === 0) {
        const m = /^\{\s*([a-zA-Z_][\w]*)/.exec(message.slice(i));
        if (m) names.add(m[1]!);
      }
      depth++;
    } else if (message[i] === "}") depth--;
  }
  return [...names].sort();
}

const dir = path.join(import.meta.dirname, "../src/i18n/messages");
const catalogues = new Map(
  LOCALES.map((l) => [l, flatten(JSON.parse(readFileSync(path.join(dir, `${l}.json`), "utf8")) as Tree)]),
);
const allKeys = new Set([...catalogues.values()].flatMap((c) => [...c.keys()]));
const problems: string[] = [];

for (const key of [...allKeys].sort()) {
  const values = LOCALES.map((l) => catalogues.get(l)!.get(key));
  LOCALES.forEach((l, i) => {
    if (values[i] === undefined) problems.push(`[${l}] missing key ${key}`);
    else if (!values[i]!.trim()) problems.push(`[${l}] empty value for ${key}`);
  });
  const present = values.filter((v): v is string => v !== undefined);
  const sets = present.map((v) => placeholders(v).join(","));
  if (new Set(sets).size > 1) problems.push(`placeholder mismatch for ${key}: ${sets.join(" | ")}`);
}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\n${problems.length} i18n problem(s).`);
  process.exit(1);
}
console.log(`i18n OK: ${allKeys.size} keys × ${LOCALES.length} locales, placeholders consistent.`);
