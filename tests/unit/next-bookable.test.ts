import { describe, expect, it } from "vitest";
import { nextBookableRun } from "@/modules/dashboard/next-bookable";

const t = (hh: number, mm = 0) => new Date(Date.UTC(2026, 11, 1, hh, mm)).toISOString();
const slot = (h: number, m: number, status = "available") => ({ start: t(h, m), end: t(m === 30 ? h + 1 : h, m === 30 ? 0 : 30), status });

describe("nextBookableRun", () => {
  it("skips a lone free slot shorter than the minimum", () => {
    const slots = [slot(10, 0), slot(10, 30, "booked"), slot(11, 0), slot(11, 30)];
    expect(nextBookableRun(slots, 60, Date.parse(t(9)))).toMatchObject({ start: t(11), end: t(12) });
  });
  it("never starts in the past", () => {
    const slots = [slot(10, 0), slot(10, 30), slot(11, 0)];
    expect(nextBookableRun(slots, 60, Date.parse(t(10, 10)))).toMatchObject({ start: t(10, 30), end: t(11, 30) });
  });
  it("returns null when no window fits", () => {
    expect(nextBookableRun([slot(10, 0), slot(10, 30, "booked")], 60, 0)).toBeNull();
  });
});
