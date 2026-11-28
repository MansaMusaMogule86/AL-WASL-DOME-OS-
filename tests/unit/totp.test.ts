import { describe, expect, it } from "vitest";
import { base32Decode, hotp, totp } from "../e2e/support/totp";

// RFC 6238 Appendix B (SHA-1): secret = ASCII "12345678901234567890", 8 digits.
// Public test vector, not a credential (reviewed gitleaks exception in .gitleaksignore).
const RFC_SECRET_B32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("TOTP test helper", () => {
  it("decodes base32", () => {
    expect(base32Decode(RFC_SECRET_B32).toString("ascii")).toBe("12345678901234567890");
  });

  it.each([
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
    [20000000000, "65353130"],
  ])("RFC 6238 vector T=%s → %s", (t, code) => {
    expect(totp(RFC_SECRET_B32, t * 1000, 30, 8)).toBe(code);
  });

  it("RFC 4226 HOTP vectors", () => {
    const key = Buffer.from("12345678901234567890");
    expect([0n, 1n, 2n, 9n].map((c) => hotp(key, c))).toEqual(["755224", "287082", "359152", "520489"]);
  });
});
