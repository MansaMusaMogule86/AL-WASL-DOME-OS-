import { describe, expect, it } from "vitest";
import { BULK_MAX_ROWS, parseBulk, splitArrivals } from "@/modules/bookings/bulk";
import { errorKey } from "@/modules/bookings/errors";
import en from "@/i18n/messages/en.json";

describe("bulk batch parser (module 06)", () => {
  it("parses valid rows and skips the header", () => {
    const r = parseBulk("resource,date,start,end,name,phone\nP1,2026-12-01,18:00,19:00,Sara,+971501234567\nP2,2026-12-01,18:00,19:00");
    expect(r.errors).toEqual([]);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ line: 2, resource: "P1", name: "Sara", phone: "+971501234567" });
  });

  it("reports each invalid row with its line and a code", () => {
    const r = parseBulk(
      ["P1,2026-12-01", "P1,2026-13-45,18:00,19:00", "P1,2026-12-01,25:00,26:00", "P1,2026-12-01,19:00,18:00", "P1,2026-12-01,18:00,19:00,X,0501"].join("\n"),
    );
    expect(r.rows).toEqual([]);
    expect(r.errors).toEqual([
      { line: 1, code: "columns" },
      { line: 2, code: "date" },
      { line: 3, code: "time" },
      { line: 4, code: "range" },
      { line: 5, code: "phone" },
    ]);
  });

  it("rejects duplicate rows inside a batch (case-insensitive code)", () => {
    const r = parseBulk("P1,2026-12-01,18:00,19:00\np1,2026-12-01,18:00,19:00");
    expect(r.rows).toHaveLength(1);
    expect(r.errors).toEqual([{ line: 2, code: "duplicate" }]);
  });

  it("keeps valid and invalid rows separate (mixed batch)", () => {
    const r = parseBulk("P1,2026-12-01,18:00,19:00\nbroken\nP2,2026-12-02,10:00,11:00");
    expect(r.rows.map((x) => x.line)).toEqual([1, 3]);
    expect(r.errors).toEqual([{ line: 2, code: "columns" }]);
  });

  it("bounds the batch size", () => {
    const lines = Array.from({ length: BULK_MAX_ROWS + 5 }, (_, i) => `P1,2026-12-01,${String(i % 24).padStart(2, "0")}:00,${String(i % 24).padStart(2, "0")}:30`);
    const r = parseBulk(lines.join("\n"));
    expect(r.tooMany).toBe(true);
    expect(r.rows.length + r.errors.length).toBe(BULK_MAX_ROWS);
  });

  it("ignores blank lines and tolerates CRLF", () => {
    const r = parseBulk("\r\nP1,2026-12-01,18:00,19:00\r\n\r\n");
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]!.line).toBe(2);
  });
});

describe("reception arrivals split (module 07)", () => {
  const at = (iso: string) => ({ status: "confirmed", start: iso });
  const now = Date.parse("2026-12-01T15:00:00Z");

  it("flags confirmed bookings more than 15 minutes past start as late", () => {
    const r = splitArrivals([at("2026-12-01T14:44:00Z"), at("2026-12-01T14:45:00Z"), at("2026-12-01T15:30:00Z")], now);
    expect(r.late.map((b) => b.start)).toEqual(["2026-12-01T14:44:00Z"]);
    expect(r.upcoming).toHaveLength(2);
  });

  it("never lists cancelled or no-show bookings as arrivals; checked-in and completed are arrived", () => {
    const r = splitArrivals(
      [{ status: "cancelled", start: "2026-12-01T10:00:00Z" }, { status: "no_show", start: "2026-12-01T10:00:00Z" },
       { status: "checked_in", start: "2026-12-01T14:00:00Z" }, { status: "completed", start: "2026-12-01T13:00:00Z" }],
      now,
    );
    expect(r.late).toEqual([]);
    expect(r.upcoming).toEqual([]);
    expect(r.arrived).toHaveLength(2);
  });
});

describe("booking error keys", () => {
  const withState = (code: string) => ({ cause: { code } });

  it("maps engine SQLSTATEs to translation keys", () => {
    expect(errorKey(withState("23P01"))).toBe("slotUnavailable");
    expect(errorKey(withState("AW020"))).toBe("invalidTransition");
    expect(errorKey(withState("AW024"))).toBe("reasonRequired");
    expect(errorKey(withState("42501"))).toBe("forbidden");
    expect(errorKey(new Error("boom"))).toBe("internal");
  });

  it("every mapped key has an English message (no raw database text is ever shown)", () => {
    for (const code of ["23P01", "42501", "23505", "AW010", "AW011", "AW012", "AW013", "AW014", "AW015", "AW016", "AW020", "AW021", "AW022", "AW023", "AW024", "22023"]) {
      const key = errorKey(withState(code));
      expect(en.bookingOps.errors, `${code} → ${key}`).toHaveProperty(key);
    }
  });
});
