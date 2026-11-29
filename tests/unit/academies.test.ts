import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { csvCell } from "@/lib/csv";
import { pgIntArray, pgTextArray } from "@/lib/pg-array";
import { MAX_ACADEMY_LOGO_BYTES, validateAcademyLogoUpload } from "@/modules/academies/logo-upload";
import { ACADEMY_LOGO_BY_SLUG, ACADEMY_LOGO_SIZES, academyInitials, resolveAcademyLogo } from "@/modules/academies/logos";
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

describe("academy logos & branding", () => {
  it("maps every configured slug to an existing non-empty image asset under public/", () => {
    const entries = Object.entries(ACADEMY_LOGO_BY_SLUG);
    expect(entries).toHaveLength(8);
    for (const [, webPath] of entries) {
      const diskPath = join("public", webPath.replace(/^\//, ""));
      expect(existsSync(diskPath)).toBe(true);
      const bytes = readFileSync(diskPath);
      expect(bytes.byteLength).toBeGreaterThan(100);
      // Verify valid image magic bytes (PNG, JPEG, or WebP)
      const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
      const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      const isWebp =
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
      expect(isPng || isJpeg || isWebp).toBe(true);
    }
  });

  it("exposes standardized CRM logo sizes", () => {
    expect(ACADEMY_LOGO_SIZES).toEqual({
      calendar: 24,
      dropdown: 32,
      widget: 40,
      table: 38,
      card: 96,
      profile: 112,
    });
  });

  it("resolves logos by stable slug and never assigns a logo to an unverified identity slug", () => {
    expect(resolveAcademyLogo({ slug: "psg-academy-uae", logoMode: "default" })).toBe("/branding/academies/psg-academy-uae.png");
    expect(resolveAcademyLogo({ slug: "we-make-footballers", logoMode: "default" })).toBe("/branding/academies/we-make-footballers.png");
    expect(resolveAcademyLogo({ slug: "shoot-shooting-academy-identity-unverified", logoMode: "default" })).toBeNull();
    expect(resolveAcademyLogo({ slug: "psg-academy-uae", logoMode: "none" })).toBeNull();
    expect(
      resolveAcademyLogo({
        id: "27c05855-88b2-45f1-9da2-717af8ecb4a3",
        slug: "psg-academy-uae",
        logoMode: "custom",
        logoStoragePath: "11111111-1111-1111-1111-111111111111/27c05855-88b2-45f1-9da2-717af8ecb4a3/22222222-2222-2222-2222-222222222222.png",
      }),
    ).toMatch(/^\/api\/v1\/academies\/27c05855-88b2-45f1-9da2-717af8ecb4a3\/logo\?v=/);
  });

  it("derives clean initials for missing-logo placeholders", () => {
    expect(academyInitials("Shoot / Shooting Academy (identity unverified)")).toBe("SS");
    expect(academyInitials("ABC Football Academy")).toBe("AF");
  });

  it("validates PNG, WebP, and clean SVG uploads while blocking spoofed, oversized, and unsafe files", () => {
    const validPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    expect(validateAcademyLogoUpload({ bytes: validPng, mimeType: "image/png" }).ok).toBe(true);

    const validWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x20, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
    expect(validateAcademyLogoUpload({ bytes: validWebp, mimeType: "image/webp" }).ok).toBe(true);

    const validSvg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#F26522"/></svg>');
    expect(validateAcademyLogoUpload({ bytes: validSvg, mimeType: "image/svg+xml" }).ok).toBe(true);

    // Executable spoofed as PNG
    const spoofedExe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
    expect(validateAcademyLogoUpload({ bytes: spoofedExe, mimeType: "image/png" })).toEqual({ ok: false, error: "invalidContent" });

    // Oversized file
    expect(validateAcademyLogoUpload({ bytes: new Uint8Array(MAX_ACADEMY_LOGO_BYTES + 1), mimeType: "image/png" })).toEqual({
      ok: false,
      error: "fileTooLarge",
    });

    // Unsafe SVGs
    const scriptSvg = new TextEncoder().encode('<svg><script>alert(1)</script></svg>');
    expect(validateAcademyLogoUpload({ bytes: scriptSvg, mimeType: "image/svg+xml" })).toEqual({ ok: false, error: "unsafeSvg" });

    const onloadSvg = new TextEncoder().encode('<svg onload="alert(1)"><rect width="10" height="10"/></svg>');
    expect(validateAcademyLogoUpload({ bytes: onloadSvg, mimeType: "image/svg+xml" })).toEqual({ ok: false, error: "unsafeSvg" });

    const externalHrefSvg = new TextEncoder().encode('<svg><image href="https://evil.example/x.png"/></svg>');
    expect(validateAcademyLogoUpload({ bytes: externalHrefSvg, mimeType: "image/svg+xml" })).toEqual({ ok: false, error: "unsafeSvg" });
  });
});
