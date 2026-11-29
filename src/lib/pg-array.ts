/**
 * Postgres array literals for Drizzle `sql` templates, which expand a JS array into a
 * parenthesised list ("($1,$2)" / "()") instead of an array parameter.
 * Use as `${pgTextArray(xs)}::text[]` / `${pgIntArray(ns)}::smallint[]`.
 */
export function pgTextArray(xs: readonly string[]): string {
  return `{${xs.map((x) => `"${x.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",")}}`;
}

export function pgIntArray(ns: readonly number[]): string {
  if (!ns.every(Number.isSafeInteger)) throw new TypeError("pgIntArray: integers only");
  return `{${ns.join(",")}}`;
}
