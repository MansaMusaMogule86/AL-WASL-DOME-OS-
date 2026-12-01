import Link from "next/link";
import { smallBtn } from "@/components/sports/sports-ui";

export const shiftMonth = (month: string, n: number) => {
  const [y, mo] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, mo! - 1 + n, 1)).toISOString().slice(0, 7);
};
export const monthLabel = (month: string, locale: "en" | "ar") =>
  new Intl.DateTimeFormat(locale === "ar" ? "ar-AE" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

/** ← Month → navigation (no future months). */
export function MonthNav({ base, month, current, locale, label }: { base: string; month: string; current: string; locale: "en" | "ar"; label: string }) {
  return (
    <nav className="flex items-center gap-3 text-sm" aria-label={label}>
      <Link className={smallBtn} href={`${base}?month=${shiftMonth(month, -1)}`} aria-label="−1">←</Link>
      <span className="font-medium">{monthLabel(month, locale)}</span>
      {month < current ? <Link className={smallBtn} href={`${base}?month=${shiftMonth(month, 1)}`} aria-label="+1">→</Link> : null}
    </nav>
  );
}
