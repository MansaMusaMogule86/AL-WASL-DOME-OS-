// Merges scripts/_i18n/{en,ar}-N.json fragments into src/i18n/messages/{en,ar}.json as the `bookingOps` namespace.
import { readFileSync, writeFileSync } from "node:fs";

for (const locale of ["en", "ar"]) {
  const ns = {};
  for (const n of [1, 2, 3]) Object.assign(ns, JSON.parse(readFileSync(`scripts/_i18n/${locale}-${n}.json`, "utf8")));
  const file = `src/i18n/messages/${locale}.json`;
  const json = JSON.parse(readFileSync(file, "utf8"));
  json.bookingOps = ns;
  json.nav.items.blocks = json.nav.items.blocks; // unchanged labels; nav items already exist
  writeFileSync(file, JSON.stringify(json, null, 2) + "\n");
  console.log(locale, "bookingOps keys:", Object.keys(ns).join(","));
}

// NOTE: the dmin namespace comes from scripts/_i18n/admin-{en,ar}.json and was merged separately.
