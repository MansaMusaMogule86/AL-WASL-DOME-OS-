import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { csvCell } from "@/lib/csv";
import { pgIntArray, pgTextArray } from "@/lib/pg-array";
import { academyInput, contactInput, listQuery, researchFile, sourceInput } from "@/modules/academies/schemas";

describe("academy validation", () => {
  const base = { nameEn: "Test Academy", category: "football_academy" };

  it("normalizes phone input to E.164 and rejects local formats", () => {
    expect(academyInput.parse({ ...base, phone: "+971 55 730 1090" }).phone).toBe("+971557301090");
    expect(academyInput.safeParse({ ...base, phone: "055 730 1090" }).success).toBe(false);
  });

  it("requires https websites and lower-cases emails", () => {
    expect(academyInput.safeParse({ ...base, website: "http://example.com" }).success).toBe(false);
    expect(academyInput.parse({ ...base, email: "Abc.F.Academy@Gmail.com" }).email).toBe("abc.f.academy@gmail.com");
  });

  it("de-duplicates and sorts weekdays; empty strings become undefined", () => {
    const a = academyInput.parse({ ...base, advertisedWeekdays: ["6", "1", "3", "1"], legalName: "  " });
    expect(a.advertisedWeekdays).toEqual([1, 3, 6]);
    expect(a.legalName).toBeUndefined();
    expect(academyInput.safeParse({ ...base, advertisedWeekdays: ["8"] }).success).toBe(false);
  });

  it("rejects an age range whose maximum is below its minimum", () => {
    const r = academyInput.safeParse({ ...base, advertisedAgeMin: "12", advertisedAgeMax: "6" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe("ageRange");
  });

  it("splits programs from a textarea", () => {
    expect(academyInput.parse({ ...base, programs: "Youth football\nCamps, Coaching" }).programs).toEqual(["Youth football", "Camps", "Coaching"]);
  });

  it("a contact needs an email or a phone", () => {
    expect(contactInput.safeParse({ fullName: "A Person", role: "coach" }).success).toBe(false);
    expect(contactInput.parse({ fullName: "A Person", role: "coach", phone: "+971501234567", isPrimary: "on" }).isPrimary).toBe(true);
  });

  it("a checked source needs a date; an unchecked one does not", () => {
    expect(sourceInput.safeParse({ sourceType: "other", outcome: "confirmed", summary: "Seen" }).success).toBe(false);
    expect(sourceInput.safeParse({ sourceType: "other", outcome: "not_checked", summary: "Seen" }).success).toBe(true);
  });

  it("list query falls back to safe defaults on junk input", () => {
    expect(listQuery.parse({ sort: "drop table", page: "-3", relationship: "bogus" })).toMatchObject({ sort: "name", page: 1, relationship: undefined });
  });

  it("the committed research file is valid and contains no contract or price fields", () => {
    const json = JSON.parse(readFileSync("docs/research/academies.preliminary.json", "utf8"));
    const file = researchFile.parse(json);
    expect(file.academies).toHaveLength(8);
    const names = file.academies.map((a) => a.nameEn.toLowerCase().trim());
    expect(new Set(names).size).toBe(names.length);
    for (const a of json.academies) expect(Object.keys(a).filter((k) => /contract|rent|price|invoice/i.test(k))).toEqual([]);
  });
});

describe("pg array literals", () => {
  it("escape quotes and backslashes; empty arrays are valid", () => {
    expect(pgTextArray([])).toBe("{}");
    expect(pgTextArray(['U5 "boys", 17:00', "a\\b"])).toBe('{"U5 \\"boys\\", 17:00","a\\\\b"}');
    expect(pgIntArray([1, 3, 6])).toBe("{1,3,6}");
    expect(() => pgIntArray([1.5])).toThrow();
  });
});

describe("csvCell", () => {
  it("quotes separators and doubles quotes", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell(null)).toBe("");
  });
  it("neutralizes spreadsheet formulas", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("+971500000000")).toBe("'+971500000000");
    expect(csvCell("@cmd")).toBe("'@cmd");
  });
});
