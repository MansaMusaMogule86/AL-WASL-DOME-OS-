/**
 * Short operational facility display labels for compact dashboard tables & pitch cards.
 * Removes redundant "DEMO" prefix and parenthetical capacity text; full names remain in tooltips/details.
 */
export function shortFacilityLabel(nameEn: string, nameAr: string, locale: "en" | "ar"): string {
  const raw = (locale === "ar" && nameAr ? nameAr : nameEn)
    .replace(/^DEMO\s+/i, "")
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (locale === "en") {
    const outdoorNo = /^outdoor\s+(\d+)\b/i.exec(raw);
    if (outdoorNo) return `Outdoor ${outdoorNo[1]}`;
    if (/^outdoor\b/i.test(raw)) return "Outdoor";
    if (/^party\b/i.test(raw)) return "Party Area";
    if (/^full\s+dome\b/i.test(raw)) return "Full Dome";
  }
  return raw;
}
