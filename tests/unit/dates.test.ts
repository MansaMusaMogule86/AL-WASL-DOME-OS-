import { describe, expect, it } from "vitest";
import {
  addDays,
  businessDateOf,
  businessDayRange,
  businessMonthRange,
  DateError,
  formatDateTime,
  isoWeekday,
  parseBusinessDate,
  zonedTimeToInstant,
  zoneOffsetMs,
} from "@/lib/dates";

const d = parseBusinessDate;

describe("Asia/Dubai business day boundaries", () => {
  it("Dubai midnight is 20:00Z of the previous UTC day", () => {
    expect(zonedTimeToInstant(d("2026-12-01"), "00:00").toISOString()).toBe("2026-11-30T20:00:00.000Z");
  });

  it("19:59:59.999Z belongs to the earlier business date; 20:00Z to the next", () => {
    expect(businessDateOf(new Date("2026-11-30T19:59:59.999Z"))).toBe("2026-11-30");
    expect(businessDateOf(new Date("2026-11-30T20:00:00.000Z"))).toBe("2026-12-01");
  });

  it("day range is [20:00Z prev, 20:00Z) and exactly 24h", () => {
    const { start, end } = businessDayRange(d("2026-12-01"));
    expect(start.toISOString()).toBe("2026-11-30T20:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-01T20:00:00.000Z");
    expect(end.getTime() - start.getTime()).toBe(86_400_000);
  });

  it("year boundary and leap day", () => {
    expect(businessDateOf(new Date("2026-12-31T20:00:00Z"))).toBe("2027-01-01");
    expect(addDays(d("2028-02-28"), 1)).toBe("2028-02-29");
    expect(addDays(d("2027-02-28"), 1)).toBe("2027-03-01");
    expect(addDays(d("2027-01-01"), -1)).toBe("2026-12-31");
  });

  it("offset is +4h every hour of a full year (no DST)", () => {
    const start = Date.UTC(2026, 0, 1);
    for (let h = 0; h < 366 * 24; h++) {
      const off = zoneOffsetMs(new Date(start + h * 3_600_000), "Asia/Dubai");
      if (off !== 4 * 3_600_000) throw new Error(`unexpected offset ${off} at hour ${h}`);
    }
  });

  it("evening peak slot 18:00–19:00 GST maps to 14:00–15:00Z", () => {
    expect(zonedTimeToInstant(d("2026-12-01"), "18:00").toISOString()).toBe("2026-12-01T14:00:00.000Z");
  });
});

describe("generic zone correctness (DST zones)", () => {
  it("Europe/London day ranges are 23h and 25h across DST changes", () => {
    const spring = businessDayRange(d("2026-03-29"), "Europe/London");
    const autumn = businessDayRange(d("2026-10-25"), "Europe/London");
    expect(spring.end.getTime() - spring.start.getTime()).toBe(23 * 3_600_000);
    expect(autumn.end.getTime() - autumn.start.getTime()).toBe(25 * 3_600_000);
  });

  it("round-trips every hour of a DST year", () => {
    const start = Date.UTC(2026, 0, 1);
    for (let h = 0; h < 365 * 24; h += 1) {
      const instant = new Date(start + h * 3_600_000);
      const date = businessDateOf(instant, "America/New_York");
      const { start: s, end: e } = businessDayRange(date, "America/New_York");
      if (!(s <= instant && instant < e)) throw new Error(`instant ${instant.toISOString()} outside its day`);
    }
  });
});

describe("validation", () => {
  it.each(["2026-02-30", "2026-13-01", "26-01-01", "2026-1-1", "", "2026-01-01T00:00"])("rejects date %j", (v) => {
    expect(() => parseBusinessDate(v)).toThrow(DateError);
  });

  it.each(["24:00", "9:00", "12:60", "noon"])("rejects time %j", (t) => {
    expect(() => zonedTimeToInstant(d("2026-01-01"), t)).toThrow(DateError);
  });

  it("rejects unknown zones and invalid instants", () => {
    expect(() => businessDateOf(new Date(), "Mars/Olympus")).toThrow(DateError);
    expect(() => businessDateOf(new Date("nope"))).toThrow(DateError);
  });
});

describe("helpers", () => {
  it("ISO weekday", () => {
    expect(isoWeekday(d("2026-11-30"))).toBe(1); // Monday
    expect(isoWeekday(d("2026-12-06"))).toBe(7); // Sunday
  });

  it("formats in the business zone, both locales, Western digits", () => {
    const i = new Date("2026-12-01T14:00:00Z");
    expect(formatDateTime(i, "en")).toMatch(/6:00\s?PM/);
    expect(formatDateTime(i, "ar")).toMatch(/6:00/);
  });
});

describe("businessMonthRange (Asia/Dubai)", () => {
  it("starts at local midnight on the 1st and ends at local midnight on the next 1st", () => {
    const r = businessMonthRange(parseBusinessDate("2026-11-29"));
    expect(r.start.toISOString()).toBe("2026-10-31T20:00:00.000Z");
    expect(r.end.toISOString()).toBe("2026-11-30T20:00:00.000Z");
  });
  it("rolls over the year in December", () => {
    const r = businessMonthRange(parseBusinessDate("2026-12-31"));
    expect(r.start.toISOString()).toBe("2026-11-30T20:00:00.000Z");
    expect(r.end.toISOString()).toBe("2026-12-31T20:00:00.000Z");
  });
  it("handles February in a leap year", () => {
    const r = businessMonthRange(parseBusinessDate("2028-02-29"));
    expect(r.end.getTime() - r.start.getTime()).toBe(29 * 86_400_000);
  });
});
