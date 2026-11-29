/** Booking calendar (module 01) — pure grid logic. The engine stays the authority; these only shape its output. */
import { describe, expect, it } from "vitest";
import {
  blockingBookingAt,
  durationOptions,
  errorKey,
  occupiesTime,
  ownBookingAt,
  rowMinutes,
  rowPosition,
  timeRows,
  type CalendarBooking,
  type CalendarResource,
  type CalendarSlot,
} from "@/modules/bookings/calendar";

const T = (hhmm: string, day = "2026-12-10") => `${day}T${hhmm}:00.000Z`;
const NOW = Date.parse(T("12:00"));
const res = (id: string, units: string[], slot = 30, min = 60, max = 180): CalendarResource => ({
  id, code: id, units, slotMinutes: slot, minDurationMinutes: min, maxDurationMinutes: max,
});
const P1 = res("P1", ["IN-1"]);
const P2 = res("P2", ["IN-2"]);
const DOME = res("DOME", ["IN-1", "IN-2", "IN-3"]);
const PARTY = res("PARTY", ["PARTY-1"], 60, 120, 240);
const byId = new Map([P1, P2, DOME, PARTY].map((r) => [r.id, r]));
const bk = (id: string, resource: string, start: string, end: string, status = "confirmed", holdExpiresAt: string | null = null): CalendarBooking => ({
  id, status, start: T(start), end: T(end), holdExpiresAt: holdExpiresAt && T(holdExpiresAt), resource: { id: resource },
});
const slots = (from: string, n: number, minutes: number, status: (i: number) => CalendarSlot["status"] = () => "available") =>
  Array.from({ length: n }, (_, i) => {
    const s = Date.parse(T(from)) + i * minutes * 60_000;
    return { start: new Date(s).toISOString(), end: new Date(s + minutes * 60_000).toISOString(), status: status(i), price: null };
  });

describe("occupiesTime", () => {
  it("live holds occupy; expired holds, cancellations and expiries do not", () => {
    expect(occupiesTime(bk("a", "P1", "13:00", "14:00", "held", "12:10"), NOW)).toBe(true);
    expect(occupiesTime(bk("a", "P1", "13:00", "14:00", "held", "11:59"), NOW)).toBe(false);
    expect(occupiesTime(bk("a", "P1", "13:00", "14:00", "pending_payment", null), NOW)).toBe(false);
    expect(occupiesTime(bk("a", "P1", "13:00", "14:00", "cancelled"), NOW)).toBe(false);
    expect(occupiesTime(bk("a", "P1", "13:00", "14:00", "expired"), NOW)).toBe(false);
    expect(occupiesTime(bk("a", "P1", "13:00", "14:00", "checked_in"), NOW)).toBe(true);
  });
});

describe("shared physical units (full dome ↔ pitches)", () => {
  const pitch = bk("p", "P1", "18:00", "19:00");
  const dome = bk("d", "DOME", "20:00", "21:00");
  const all = [pitch, dome];

  it("a pitch booking blocks the full dome", () => {
    expect(blockingBookingAt(DOME, T("18:30"), T("19:00"), all, byId, NOW)?.id).toBe("p");
  });
  it("a full-dome booking blocks every pitch", () => {
    expect(blockingBookingAt(P1, T("20:00"), T("20:30"), all, byId, NOW)?.id).toBe("d");
    expect(blockingBookingAt(P2, T("20:00"), T("20:30"), all, byId, NOW)?.id).toBe("d");
  });
  it("pitches are independent and adjacent times do not block", () => {
    expect(blockingBookingAt(P2, T("18:00"), T("18:30"), all, byId, NOW)).toBeNull();
    expect(blockingBookingAt(DOME, T("19:00"), T("19:30"), all, byId, NOW)).toBeNull();
  });
  it("an expired hold blocks nothing", () => {
    const expired = bk("h", "P1", "15:00", "16:00", "held", "11:00");
    expect(blockingBookingAt(DOME, T("15:00"), T("15:30"), [expired], byId, NOW)).toBeNull();
    expect(ownBookingAt(P1, T("15:00"), T("15:30"), [expired], NOW)).toBeNull();
  });
  it("own booking is found only on the same resource", () => {
    expect(ownBookingAt(P1, T("18:30"), T("19:00"), all, NOW)?.id).toBe("p");
    expect(ownBookingAt(DOME, T("18:30"), T("19:00"), all, NOW)).toBeNull();
  });
});

describe("durationOptions (min duration and 30/60-minute boundaries)", () => {
  it("30-minute resource: slot multiples from min to max", () => {
    expect(durationOptions(P1, T("14:00"), slots("14:00", 10, 30))).toEqual([60, 90, 120, 150, 180]);
  });
  it("stops at the first unavailable slot", () => {
    const s = slots("14:00", 10, 30, (i) => (i === 3 ? "booked" : "available"));
    expect(durationOptions(P1, T("14:00"), s)).toEqual([60, 90]);
  });
  it("offers nothing when the minimum duration cannot fit (e.g. one slot before closing)", () => {
    expect(durationOptions(P1, T("14:00"), slots("14:00", 1, 30))).toEqual([]);
    const s = slots("14:00", 4, 30, (i) => (i === 1 ? "closed" : "available"));
    expect(durationOptions(P1, T("14:00"), s)).toEqual([]);
  });
  it("60-minute resource: 120–240 in 60-minute steps, never a 30-minute boundary", () => {
    expect(durationOptions(PARTY, T("14:00"), slots("14:00", 6, 60))).toEqual([120, 180, 240]);
  });
  it("a start that is not a slot start offers nothing", () => {
    expect(durationOptions(PARTY, T("14:30"), slots("14:00", 6, 60))).toEqual([]);
  });
});

describe("grid rows", () => {
  const dayStart = Date.parse(T("00:00")) - 4 * 3_600_000; // Dubai midnight = 20:00Z the day before
  it("uses the smallest slot length when 30- and 60-minute resources are mixed", () => {
    expect(rowMinutes([P1, PARTY])).toBe(30);
    expect(rowMinutes([PARTY])).toBe(60);
  });
  it("rows are minutes from business-day start, covering every column", () => {
    const rows = timeRows([{ dayStart, slots: slots("04:00", 2, 30) }, { dayStart, slots: slots("04:00", 2, 60) }], 30);
    // 04:00Z = 08:00 Dubai = 480 minutes; two 60-minute slots end at 10:00 Dubai.
    expect(rows).toEqual([480, 510, 540, 570]);
  });
  it("week columns on different dates share the same time-of-day rows", () => {
    const next = dayStart + 86_400_000;
    const rows = timeRows([{ dayStart, slots: slots("04:00", 2, 30) }, { dayStart: next, slots: slots("04:00", 2, 30, undefined).map((s) => ({ ...s, start: new Date(Date.parse(s.start) + 86_400_000).toISOString(), end: new Date(Date.parse(s.end) + 86_400_000).toISOString() })) }], 30);
    expect(rows).toEqual([480, 510]);
  });
  it("current-time position and out-of-range", () => {
    expect(rowPosition([480, 510, 540], 30, 525)).toEqual({ index: 1, fraction: 0.5 });
    expect(rowPosition([480, 510, 540], 30, 470)).toBeNull();
    expect(rowPosition([480, 510, 540], 30, 570)).toBeNull();
  });
});

describe("error mapping", () => {
  it("maps engine problem codes to translation keys and never passes raw text", () => {
    expect(errorKey("SLOT_UNAVAILABLE")).toBe("slotUnavailable");
    expect(errorKey("IN_PAST")).toBe("inPast");
    expect(errorKey("INVALID_DURATION")).toBe("invalidDuration");
    expect(errorKey("something else")).toBe("generic");
    expect(errorKey(undefined)).toBe("generic");
  });
});
