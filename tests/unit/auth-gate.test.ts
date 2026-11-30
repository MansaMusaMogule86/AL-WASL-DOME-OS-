import { describe, expect, it } from "vitest";
import { decideStaffAccess, safeNextPath } from "@/lib/auth/gate";
import { buildCsp, generateNonce } from "@/lib/security/csp";

const ORG_A = "00000000-0000-0000-0000-00000000000a";
const ORG_B = "00000000-0000-0000-0000-00000000000b";
const staffA = { organizationId: ORG_A, isStaff: true };
const staffB = { organizationId: ORG_B, isStaff: true };
const customerA = { organizationId: ORG_A, isStaff: false };

describe("decideStaffAccess (AC5)", () => {
  it("no session → sign-in", () => {
    expect(decideStaffAccess({ claims: null, memberships: [staffA], hasVerifiedFactor: true })).toEqual({
      kind: "sign-in",
    });
  });

  it("no staff membership → no-access, regardless of MFA", () => {
    for (const aal of ["aal1", "aal2"] as const) {
      expect(
        decideStaffAccess({ claims: { sub: "u", aal }, memberships: [customerA], hasVerifiedFactor: true }).kind,
      ).toBe("no-access");
      expect(decideStaffAccess({ claims: { sub: "u", aal }, memberships: [], hasVerifiedFactor: false }).kind).toBe(
        "no-access",
      );
    }
  });

  it("staff at aal1 without a factor must enrol; with a factor must verify", () => {
    expect(decideStaffAccess({ claims: { sub: "u", aal: "aal1" }, memberships: [staffA], hasVerifiedFactor: false }).kind).toBe(
      "mfa-enroll",
    );
    expect(decideStaffAccess({ claims: { sub: "u", aal: "aal1" }, memberships: [staffA], hasVerifiedFactor: true }).kind).toBe(
      "mfa-verify",
    );
  });

  it("staff at aal2 → ok, default organization is the first staff membership", () => {
    expect(
      decideStaffAccess({ claims: { sub: "u", aal: "aal2" }, memberships: [customerA, staffB, staffA], hasVerifiedFactor: true }),
    ).toEqual({ kind: "ok", organizationId: ORG_B });
  });

  it("requested organization is honoured only if the user is staff there", () => {
    const base = { claims: { sub: "u", aal: "aal2" as const }, hasVerifiedFactor: true };
    expect(decideStaffAccess({ ...base, memberships: [staffA, staffB], requestedOrganizationId: ORG_B })).toEqual({
      kind: "ok",
      organizationId: ORG_B,
    });
    expect(
      decideStaffAccess({ ...base, memberships: [staffA], requestedOrganizationId: ORG_B }),
    ).toEqual({ kind: "ok", organizationId: ORG_A });
  });
});

describe("safeNextPath (open-redirect protection)", () => {
  it.each([
    ["/en/app/staff", "/en/app/staff"],
    ["/ar/app", "/ar/app"],
    ["/en/app?x=1", "/en/app?x=1"],
    ["/ar/invite/" + "a".repeat(43), "/ar/invite/" + "a".repeat(43)],
  ])("allows %s", (input, out) => expect(safeNextPath(input, "en")).toBe(out));

  it.each([
    "https://evil.example/en/app",
    "//evil.example/en/app",
    "/\\evil.example",
    "/en/sign-in",
    "/fr/app",
    "/en/apples",
    "/en/invite/short",
    "/en/invite/" + "a".repeat(43) + "/../../evil",
    "javascript:alert(1)",
    "/en/app\u0000",
    "",
    null,
    undefined,
  ])("rejects %j", (input) => expect(safeNextPath(input as string, "en")).toBe("/en/app"));
});

describe("CSP", () => {
  it("production policy has no unsafe-inline/eval for scripts and blocks framing", () => {
    const nonce = generateNonce();
    const csp = buildCsp({ nonce, isDev: false, supabaseUrl: "https://abc.supabase.co/" });
    const script = csp.split("; ").find((d) => d.startsWith("script-src"))!;
    expect(script).toBe(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src 'self' https://abc.supabase.co");
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("development adds only eval + websocket", () => {
    const csp = buildCsp({ nonce: generateNonce(), isDev: true });
    expect(csp).toMatch(/script-src [^;]*'unsafe-eval'/);
    expect(csp).toMatch(/connect-src 'self' ws:/);
    expect(csp).not.toContain("upgrade-insecure-requests");
  });

  it("nonces are unique and well-formed; malformed nonces are rejected", () => {
    const set = new Set(Array.from({ length: 1000 }, generateNonce));
    expect(set.size).toBe(1000);
    expect(() => buildCsp({ nonce: "x'; script-src *", isDev: false })).toThrow();
  });
});

describe("MFA-exempt DEMO organizations skip MFA (D-054)", () => {
  const demo = { organizationId: ORG_A, isStaff: true, mfaExempt: true };
  const real = { organizationId: ORG_B, isStaff: true, mfaExempt: false };
  const aal1 = { sub: "u", aal: "aal1" as const };
  it("aal1 staff of a DEMO organization enters it without MFA", () => {
    expect(decideStaffAccess({ claims: aal1, memberships: [demo], hasVerifiedFactor: false })).toEqual({ kind: "ok", organizationId: ORG_A });
    expect(decideStaffAccess({ claims: aal1, memberships: [demo], hasVerifiedFactor: true })).toEqual({ kind: "ok", organizationId: ORG_A });
  });
  it("a real organization still requires MFA, even next to a DEMO one", () => {
    expect(decideStaffAccess({ claims: aal1, memberships: [real], hasVerifiedFactor: false }).kind).toBe("mfa-enroll");
    expect(decideStaffAccess({ claims: aal1, memberships: [real, demo], hasVerifiedFactor: true, requestedOrganizationId: ORG_B }).kind).toBe("mfa-verify");
    expect(decideStaffAccess({ claims: aal1, memberships: [real, demo], hasVerifiedFactor: true })).toEqual({ kind: "ok", organizationId: ORG_A });
  });
});
