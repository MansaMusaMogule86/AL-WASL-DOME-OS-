import { describe, expect, it } from "vitest";
import {
  add,
  allocate,
  applyRateBps,
  compare,
  divRoundHalfUp,
  formatMoney,
  money,
  MoneyError,
  multiply,
  parseMajor,
  subtract,
  sum,
  toJSON,
  toMajorString,
  vatFromGross,
  vatOnNet,
} from "@/lib/money";

const aed = (n: bigint | number) => money(n, "AED");

describe("construction & parsing", () => {
  it("rejects unsafe or fractional numbers", () => {
    expect(() => money(1.5)).toThrow(MoneyError);
    expect(() => money(Number.MAX_SAFE_INTEGER + 1)).toThrow(MoneyError);
    expect(() => money(1, "XXX" as never)).toThrow(MoneyError);
  });

  it.each([
    ["0", 0n],
    ["150", 15000n],
    ["150.5", 15050n],
    ["150.05", 15005n],
    ["-0.25", -25n],
    ["  42.00 ", 4200n],
    ["999999999999999.99", 99999999999999999n],
  ])("parseMajor(%s) = %s fils", (input, minor) => {
    expect(parseMajor(input).amountMinor).toBe(minor);
  });

  it.each(["", "1,000", "1e3", "12.345", "0x10", ".5", "5.", "--1", "NaN", "١٢"])("rejects %j", (input) => {
    expect(() => parseMajor(input)).toThrow(MoneyError);
  });

  it("respects 3-decimal currencies", () => {
    expect(parseMajor("1.234", "KWD").amountMinor).toBe(1234n);
    expect(toMajorString(money(1234n, "KWD"))).toBe("1.234");
  });

  it("round-trips parse/format exactly for every fils value 0..20000", () => {
    for (let i = -20000; i <= 20000; i++) {
      const m = aed(i);
      expect(parseMajor(toMajorString(m)).amountMinor).toBe(BigInt(i));
    }
  });

  it("handles amounts beyond Number precision", () => {
    const big = aed(9_007_199_254_740_993n); // 2^53 + 1
    expect(toMajorString(add(big, aed(1n)))).toBe("90071992547409.94");
  });
});

describe("arithmetic", () => {
  it("adds, subtracts, sums, multiplies", () => {
    expect(add(aed(100), aed(250)).amountMinor).toBe(350n);
    expect(subtract(aed(100), aed(250)).amountMinor).toBe(-150n);
    expect(sum([aed(1), aed(2), aed(3)]).amountMinor).toBe(6n);
    expect(multiply(aed(15000), 3).amountMinor).toBe(45000n);
    expect(() => multiply(aed(1), 1.5)).toThrow(MoneyError);
  });

  it("refuses to mix currencies", () => {
    expect(() => add(aed(1), money(1, "USD"))).toThrow(/mismatch/);
    expect(() => compare(aed(1), money(1, "USD"))).toThrow(/mismatch/);
  });

  it.each([
    [5n, 2n, 3n],
    [-5n, 2n, -3n],
    [4n, 2n, 2n],
    [1n, 3n, 0n],
    [2n, 3n, 1n],
    [-1n, 3n, 0n],
    [-2n, 3n, -1n],
    [7n, -2n, -4n],
  ])("divRoundHalfUp(%s, %s) = %s", (n, d, q) => {
    expect(divRoundHalfUp(n, d)).toBe(q);
  });

  it("applies basis-point rates half-up", () => {
    expect(applyRateBps(aed(1010), 500).amountMinor).toBe(51n); // 50.5 → 51
    expect(applyRateBps(aed(1009), 500).amountMinor).toBe(50n); // 50.45 → 50
    expect(() => applyRateBps(aed(1), -1)).toThrow(MoneyError);
  });
});

describe("VAT (5% = 500 bps; rounding rule provisional ⚖)", () => {
  it("net → gross", () => {
    const r = vatOnNet(aed(30000), 500);
    expect(r.tax.amountMinor).toBe(1500n);
    expect(r.gross.amountMinor).toBe(31500n);
  });

  it("gross → net + tax", () => {
    const r = vatFromGross(aed(31500), 500);
    expect(r.net.amountMinor).toBe(30000n);
    expect(r.tax.amountMinor).toBe(1500n);
  });

  it("never loses a fils: net + tax === gross for every gross 0..100000 at several rates", () => {
    for (const rate of [0, 500, 1000, 1500]) {
      for (let g = 0; g <= 100_000; g++) {
        const r = vatFromGross(aed(g), rate);
        if (r.net.amountMinor + r.tax.amountMinor !== BigInt(g)) {
          throw new Error(`lost fils at gross=${g} rate=${rate}`);
        }
      }
    }
  });

  it("gross-derived tax is within 1 fils of tax recomputed from net", () => {
    for (let g = 0; g <= 50_000; g += 7) {
      const { net, tax } = vatFromGross(aed(g), 500);
      const recomputed = applyRateBps(net, 500).amountMinor;
      expect(Math.abs(Number(recomputed - tax.amountMinor))).toBeLessThanOrEqual(1);
    }
  });
});

describe("allocate", () => {
  it("splits exactly", () => {
    expect(allocate(aed(100), [1, 1, 1]).map((m) => m.amountMinor)).toEqual([34n, 33n, 33n]);
    expect(allocate(aed(-100), [1, 1, 1]).map((m) => m.amountMinor)).toEqual([-34n, -33n, -33n]);
    expect(allocate(aed(10), [0, 1]).map((m) => m.amountMinor)).toEqual([0n, 10n]);
  });

  it("always sums to the original (exhaustive sweep)", () => {
    const weightSets = [[1, 1], [1, 2, 3], [7, 3], [1, 1, 1, 1, 1, 1, 1], [100, 1]];
    for (const w of weightSets) {
      for (let a = -500; a <= 5000; a++) {
        const parts = allocate(aed(a), w);
        expect(parts.reduce((s, p) => s + p.amountMinor, 0n)).toBe(BigInt(a));
      }
    }
  });

  it("rejects invalid weights", () => {
    expect(() => allocate(aed(1), [])).toThrow(MoneyError);
    expect(() => allocate(aed(1), [0, 0])).toThrow(MoneyError);
    expect(() => allocate(aed(1), [-1, 2])).toThrow(MoneyError);
  });
});

describe("formatting & serialisation", () => {
  it("formats AED in English and Arabic with Western digits", () => {
    const en = formatMoney(aed(1234567), "en");
    const ar = formatMoney(aed(1234567), "ar");
    expect(en).toContain("12,345.67");
    expect(en).toMatch(/AED/);
    expect(ar).toMatch(/12[,٬]345[.٫]67/);
    expect(ar).toMatch(/د\.إ|AED/);
  });

  it("formats exactly beyond float precision", () => {
    expect(formatMoney(aed(9_007_199_254_740_993n), "en")).toContain("90,071,992,547,409.93");
  });

  it("serialises integers as strings", () => {
    expect(toJSON(aed(15050))).toEqual({ amountMinor: "15050", currency: "AED" });
  });
});
