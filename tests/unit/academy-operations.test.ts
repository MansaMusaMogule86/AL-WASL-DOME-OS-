/** Academy operational set (D-048) — pure logic: transitions mirror the SQL state machine, money, dates, errors. */
import { describe, expect, it } from "vitest";
import {
  allocationInput, campInput, CONTRACT_STATUSES, CONTRACT_TRANSITIONS, contractDisplay, contractInput, daysBetween, opsErrorKey,
  settingsInput, slotInput, toMinor,
} from "@/modules/academies/operations";

const A = "11111111-1111-4111-8111-111111111111";

describe("contract state machine", () => {
  it("only approval-gated move is pending_approval → active; terminal states have no exits", () => {
    const approvals = Object.entries(CONTRACT_TRANSITIONS).flatMap(([from, xs]) => xs.filter((x) => x.approval).map((x) => `${from}→${x.to}`));
    expect(approvals).toEqual(["pending_approval→active"]);
    expect(CONTRACT_TRANSITIONS.ended).toEqual([]);
    expect(CONTRACT_TRANSITIONS.terminated).toEqual([]);
    expect(CONTRACT_TRANSITIONS.draft.map((x) => x.to)).not.toContain("active");
  });
  it("every destructive or reversing move needs a reason", () => {
    for (const xs of Object.values(CONTRACT_TRANSITIONS))
      for (const x of xs) if (["suspended", "ended", "terminated"].includes(x.to)) expect(x.needsReason).toBe(true);
  });
  it("covers every status", () => {
    expect(Object.keys(CONTRACT_TRANSITIONS).sort()).toEqual([...CONTRACT_STATUSES].sort());
  });
});

describe("money and dates", () => {
  it("converts AED strings to fils exactly", () => {
    expect(toMinor("0")).toBe(0n);
    expect(toMinor("12.5")).toBe(1250n);
    expect(toMinor("12.05")).toBe(1205n);
    expect(toMinor("999999999.99")).toBe(99999999999n);
  });
  it("counts days across months and leap years", () => {
    expect(daysBetween("2027-02-28", "2027-03-01")).toBe(1);
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2);
  });
  it("derives expired and renewal-due states", () => {
    const today = "2026-12-01";
    expect(contractDisplay({ status: "active", endsOn: "2026-11-30" }, today, 30).label).toBe("expired");
    expect(contractDisplay({ status: "active", endsOn: "2026-12-20" }, today, 30)).toMatchObject({ label: "active", renewalDue: true, daysLeft: 19 });
    expect(contractDisplay({ status: "active", endsOn: "2027-06-01" }, today, 30).renewalDue).toBe(false);
    expect(contractDisplay({ status: "draft", endsOn: "2026-12-05" }, today, 30).renewalDue).toBe(false);
  });
});

describe("input validation", () => {
  const base = { academyId: A, title: "Season", startsOn: "2027-01-01", endsOn: "2027-06-30", billingBasis: "per_session", holidayDates: "2027-02-01, 2027-02-02" };
  it("accepts a contract without a rate (no assumed prices) and parses holidays", () => {
    const r = contractInput.parse(base);
    expect(r.rate).toBeUndefined();
    expect(r.holidayDates).toEqual(["2027-02-01", "2027-02-02"]);
  });
  it("rejects bad dates, ranges and money", () => {
    expect(contractInput.safeParse({ ...base, endsOn: "2026-12-31" }).success).toBe(false);
    expect(contractInput.safeParse({ ...base, endsOn: "2029-06-30" }).success).toBe(false);
    expect(contractInput.safeParse({ ...base, rate: "12.345" }).success).toBe(false);
    expect(contractInput.safeParse({ ...base, rate: "-5" }).success).toBe(false);
    expect(contractInput.safeParse({ ...base, holidayDates: "2027-13-01" }).success).toBe(false);
  });
  it("slots need 30-minute multiples and valid weekdays", () => {
    expect(slotInput.safeParse({ resourceId: A, weekday: "3", startTime: "17:00", durationMinutes: "90" }).success).toBe(true);
    expect(slotInput.safeParse({ resourceId: A, weekday: "8", startTime: "17:00", durationMinutes: "90" }).success).toBe(false);
    expect(slotInput.safeParse({ resourceId: A, weekday: "3", startTime: "17:00", durationMinutes: "45" }).success).toBe(false);
  });
  it("allocation ranges are at most 26 weeks", () => {
    expect(allocationInput.safeParse({ from: "2027-01-01", to: "2027-07-02", skipConflicts: "on" }).success).toBe(true);
    expect(allocationInput.safeParse({ from: "2027-01-01", to: "2027-07-03" }).success).toBe(false);
  });
  it("camps need a weekday and a sane age range", () => {
    const camp = { academyId: A, name: "Camp", startsOn: "2027-01-01", endsOn: "2027-01-10", weekdays: ["1"], startTime: "09:00", durationMinutes: "120", resourceId: A, capacity: "", ageMin: "8", ageMax: "6" };
    expect(campInput.safeParse(camp).success).toBe(false);
    expect(campInput.safeParse({ ...camp, ageMax: "12" }).success).toBe(true);
    expect(campInput.safeParse({ ...camp, ageMax: "12", weekdays: [] }).success).toBe(false);
  });
  it("settings checkboxes map to booleans", () => {
    expect(settingsInput.parse({ renewalReminderDays: "30", defaultSessionMinutes: "90", defaultResourceId: "", managersCanApprove: "on" }))
      .toMatchObject({ managersCanApprove: true, showAdvertisedSchedules: false, defaultResourceId: undefined });
  });
});

describe("error mapping", () => {
  it("maps engine codes to translation keys and never leaks text", () => {
    expect(opsErrorKey({ code: "AW042" })).toBe("alreadyAllocated");
    expect(opsErrorKey({ cause: { code: "42501" } })).toBe("forbidden");
    expect(opsErrorKey({ code: "AW022" })).toBe("conflicts");
    expect(opsErrorKey(new Error("boom"))).toBe("generic");
  });
});
