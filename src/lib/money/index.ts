/**
 * Money (D-005): integer minor units as bigint + ISO 4217 code. No floats.
 *
 * Rounding: HALF-UP (half away from zero) to the minor unit, applied once per
 * operation. ⚖ Provisional — the VAT rounding rule must be confirmed by the
 * client's accountant before Phase 04 (docs/FINANCIAL_ARCHITECTURE.md §4).
 */

export const CURRENCIES = {
  AED: { minorDigits: 2 },
  USD: { minorDigits: 2 },
  EUR: { minorDigits: 2 },
  SAR: { minorDigits: 2 },
  KWD: { minorDigits: 3 },
} as const;

export type CurrencyCode = keyof typeof CURRENCIES;

export interface Money {
  readonly amountMinor: bigint;
  readonly currency: CurrencyCode;
}

export class MoneyError extends Error {
  override name = "MoneyError";
}

export function isCurrencyCode(value: string): value is CurrencyCode {
  return Object.hasOwn(CURRENCIES, value);
}

export function money(amountMinor: bigint | number, currency: CurrencyCode = "AED"): Money {
  if (typeof amountMinor === "number") {
    if (!Number.isSafeInteger(amountMinor)) {
      throw new MoneyError(`minor amount must be a safe integer, got ${amountMinor}`);
    }
    amountMinor = BigInt(amountMinor);
  }
  if (!isCurrencyCode(currency)) throw new MoneyError(`unsupported currency ${String(currency)}`);
  return Object.freeze({ amountMinor, currency });
}

const pow10 = (n: number) => 10n ** BigInt(n);

/**
 * Parse a decimal string in MAJOR units ("150", "150.5", "-0.25") exactly.
 * Rejects more fractional digits than the currency allows (no silent rounding),
 * exponents, thousands separators and anything that is not a plain decimal.
 */
export function parseMajor(input: string, currency: CurrencyCode = "AED"): Money {
  const digits = CURRENCIES[currency].minorDigits;
  const m = /^(-)?(\d{1,15})(?:\.(\d+))?$/.exec(input.trim());
  if (!m) throw new MoneyError(`invalid amount "${input}"`);
  const [, sign, whole, frac = ""] = m;
  if (frac.length > digits) {
    throw new MoneyError(`"${input}" has more than ${digits} decimal places for ${currency}`);
  }
  const minor = BigInt(whole!) * pow10(digits) + BigInt(frac.padEnd(digits, "0") || "0");
  return money(sign ? -minor : minor, currency);
}

/** Exact decimal string in major units, e.g. 15050n AED → "150.50". */
export function toMajorString(m: Money): string {
  const digits = CURRENCIES[m.currency].minorDigits;
  const neg = m.amountMinor < 0n;
  const abs = neg ? -m.amountMinor : m.amountMinor;
  const whole = abs / pow10(digits);
  const frac = (abs % pow10(digits)).toString().padStart(digits, "0");
  return `${neg ? "-" : ""}${whole}${digits ? `.${frac}` : ""}`;
}

function assertSameCurrency(a: Money, b: Money) {
  if (a.currency !== b.currency) {
    throw new MoneyError(`currency mismatch: ${a.currency} vs ${b.currency}`);
  }
}

export function add(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amountMinor + b.amountMinor, a.currency);
}

export function subtract(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amountMinor - b.amountMinor, a.currency);
}

export function sum(items: readonly Money[], currency: CurrencyCode = "AED"): Money {
  return items.reduce((acc, m) => add(acc, m), money(0n, currency));
}

export function multiply(m: Money, quantity: number | bigint): Money {
  if (typeof quantity === "number" && !Number.isSafeInteger(quantity)) {
    throw new MoneyError("quantity must be an integer; use applyRateBps for fractions");
  }
  return money(m.amountMinor * BigInt(quantity), m.currency);
}

export function compare(a: Money, b: Money): -1 | 0 | 1 {
  assertSameCurrency(a, b);
  return a.amountMinor < b.amountMinor ? -1 : a.amountMinor > b.amountMinor ? 1 : 0;
}

export const isZero = (m: Money) => m.amountMinor === 0n;
export const isNegative = (m: Money) => m.amountMinor < 0n;

/** Integer division rounding half away from zero. */
export function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new MoneyError("division by zero");
  if (denominator < 0n) {
    numerator = -numerator;
    denominator = -denominator;
  }
  const neg = numerator < 0n;
  const abs = neg ? -numerator : numerator;
  const q = (abs * 2n + denominator) / (denominator * 2n);
  return neg ? -q : q;
}

/** Basis points: 500 bps = 5%. Result rounded half-up to the minor unit. */
export function applyRateBps(m: Money, rateBps: number): Money {
  if (!Number.isSafeInteger(rateBps) || rateBps < 0) {
    throw new MoneyError("rateBps must be a non-negative integer");
  }
  return money(divRoundHalfUp(m.amountMinor * BigInt(rateBps), 10_000n), m.currency);
}

/** VAT on a tax-EXCLUSIVE net amount. */
export function vatOnNet(net: Money, rateBps: number): { net: Money; tax: Money; gross: Money } {
  const tax = applyRateBps(net, rateBps);
  return { net, tax, gross: add(net, tax) };
}

/**
 * Split a tax-INCLUSIVE gross amount. tax = round(gross × r / (1 + r));
 * net = gross − tax, so net + tax === gross always (no fils lost).
 */
export function vatFromGross(gross: Money, rateBps: number): { net: Money; tax: Money; gross: Money } {
  if (!Number.isSafeInteger(rateBps) || rateBps < 0) {
    throw new MoneyError("rateBps must be a non-negative integer");
  }
  const tax = money(
    divRoundHalfUp(gross.amountMinor * BigInt(rateBps), 10_000n + BigInt(rateBps)),
    gross.currency,
  );
  return { net: subtract(gross, tax), tax, gross };
}

/**
 * Split an amount into `weights`-proportional parts that sum exactly to the
 * original (largest-remainder method). Used for instalments, shared bookings.
 */
export function allocate(m: Money, weights: readonly number[]): Money[] {
  if (weights.length === 0 || weights.some((w) => !Number.isSafeInteger(w) || w < 0)) {
    throw new MoneyError("weights must be non-negative integers");
  }
  const total = weights.reduce((a, b) => a + BigInt(b), 0n);
  if (total === 0n) throw new MoneyError("weights must not all be zero");
  const neg = m.amountMinor < 0n;
  const abs = neg ? -m.amountMinor : m.amountMinor;
  const shares = weights.map((w) => (abs * BigInt(w)) / total);
  const remainders = weights.map((w, i) => ({ i, r: (abs * BigInt(w)) % total }));
  let left = abs - shares.reduce((a, b) => a + b, 0n);
  remainders.sort((a, b) => (b.r > a.r ? 1 : b.r < a.r ? -1 : a.i - b.i));
  for (const { i } of remainders) {
    if (left === 0n) break;
    shares[i]! += 1n;
    left -= 1n;
  }
  return shares.map((s) => money(neg ? -s : s, m.currency));
}

/** Locale-aware currency formatting from an exact decimal string (no floats). */
export function formatMoney(m: Money, locale: "en" | "ar" = "en"): string {
  const digits = CURRENCIES[m.currency].minorDigits;
  const fmt = new Intl.NumberFormat(locale === "ar" ? "ar-AE" : "en-AE", {
    style: "currency",
    currency: m.currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    numberingSystem: "latn", // Western digits in both locales (DESIGN_SYSTEM §4)
  });
  // Intl.NumberFormat accepts exact decimal strings (ECMA-402 NumberFormat v3).
  return fmt.format(toMajorString(m) as unknown as number);
}

/** Serialisation for APIs: integers only (docs/API_CONTRACTS.md). */
export function toJSON(m: Money): { amountMinor: string; currency: CurrencyCode } {
  return { amountMinor: m.amountMinor.toString(), currency: m.currency };
}
