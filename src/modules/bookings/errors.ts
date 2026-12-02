/**
 * Maps database SQLSTATEs raised by the booking engine (migration 0800) to API
 * problem codes (docs/API_CONTRACTS.md). Pure module — unit-tested.
 */
export interface ApiError {
  status: number;
  code: string;
  title: string;
}

const MAP: Record<string, ApiError> = {
  "23P01": { status: 409, code: "SLOT_UNAVAILABLE", title: "The requested time is no longer available." },
  "42501": { status: 403, code: "FORBIDDEN", title: "You do not have permission for this action." },
  "23505": { status: 409, code: "DUPLICATE", title: "A record with these details already exists." },
  AW010: { status: 422, code: "MISALIGNED_SLOT", title: "The time must align to the resource's slot length." },
  AW011: { status: 422, code: "OUTSIDE_OPERATING_HOURS", title: "The venue is not open at this time." },
  AW012: { status: 409, code: "CLOSED", title: "The facility is closed for this period." },
  AW013: { status: 422, code: "IN_PAST", title: "Bookings cannot start in the past." },
  AW014: { status: 422, code: "INVALID_DURATION", title: "The duration is not allowed for this resource." },
  AW015: { status: 409, code: "RESOURCE_UNAVAILABLE", title: "This resource is not available for booking." },
  AW016: { status: 422, code: "NO_PRICE", title: "No price is configured for part of this period." },
  AW020: { status: 409, code: "INVALID_TRANSITION", title: "The booking cannot change to that status now." },
  AW021: { status: 409, code: "IDEMPOTENCY_CONFLICT", title: "This Idempotency-Key was used with different parameters." },
  AW022: { status: 409, code: "RECURRING_CONFLICT", title: "One or more occurrences cannot be booked." },
  AW023: { status: 404, code: "NOT_FOUND", title: "Not found." },
  AW024: { status: 422, code: "REASON_REQUIRED", title: "A reason is required for this action." },
  AW030: { status: 409, code: "PRICING_CONFLICT", title: "Pricing rules overlap at the same priority." },
  AW031: { status: 409, code: "RESOURCE_IN_USE", title: "The resource has upcoming bookings." },
  // Sports & events (migration 1500)
  AW050: { status: 409, code: "SPORTS_NOT_ALLOWED", title: "This is not possible in the record's current state." },
  AW051: { status: 409, code: "CAPACITY_REACHED", title: "There are not enough places or tickets left." },
  AW052: { status: 409, code: "FIXTURES_INVALID", title: "Fixtures cannot be generated for this competition." },
  AW053: { status: 422, code: "RESULT_INVALID", title: "The result is not valid for this match." },
  AW054: { status: 409, code: "TICKET_INVALID", title: "The ticket is unknown, already used or void." },
  AW055: { status: 409, code: "RESULT_LOCKED", title: "The next round has already been played." },
  // Customers & memberships (migration 1700)
  AW060: { status: 409, code: "MEMBERSHIP_NOT_VALID", title: "The membership is not active or not valid today." },
  AW061: { status: 409, code: "MEMBERSHIP_OVERLAP", title: "The customer already has a membership for these dates." },
  AW062: { status: 409, code: "MEMBERS_ONLY", title: "This game is for members only." },
  // Academy billing (migration 2100)
  AW070: { status: 409, code: "DOCUMENT_IMMUTABLE", title: "Issued financial documents cannot be changed." },
  AW071: { status: 422, code: "INVOICE_EMPTY", title: "An invoice needs at least one line with an amount." },
  AW072: { status: 422, code: "ACADEMY_MISMATCH", title: "The payment and the invoice belong to different academies." },
  AW073: { status: 422, code: "AMOUNT_INVALID", title: "The amount is not valid for this invoice or payment." },
  // Communications, loyalty, credits (migration 2200)
  AW080: { status: 409, code: "LOYALTY_DISABLED", title: "The loyalty programme is switched off." },
  // Affiliates & commissions (migrations 2300+)
  AW090: { status: 409, code: "VERSION_DATE", title: "A new rule version must start after the latest one." },
  AW091: { status: 409, code: "BOOKING_CANCELLED", title: "The booking is cancelled." },
  AW092: { status: 422, code: "REFERRAL_CODE_INVALID", title: "The referral code is unknown or not active." },
  AW093: { status: 409, code: "COMMISSION_LOCKED", title: "The commission is already approved or paid." },
  AW094: { status: 409, code: "NOTHING_TO_PAY", title: "There are no approved commissions to pay." },
  AW095: { status: 409, code: "BELOW_MINIMUM_PAYOUT", title: "The balance is below the minimum payout." },
  AW096: { status: 409, code: "SECOND_APPROVER_REQUIRED", title: "A second, different person must approve." },
  AW097: { status: 409, code: "COMMISSION_IN_PAYOUT", title: "The commission is in a payout." },
  AW098: { status: 409, code: "OFFER_NOT_VALID", title: "The offer is not valid today." },
  AW099: { status: 409, code: "VOUCHER_ALREADY_REDEEMED", title: "This voucher was already redeemed." },
  // Marketing (migrations 2400+)
  AW100: { status: 422, code: "COUPON_UNKNOWN", title: "There is no coupon with this code." },
  AW101: { status: 409, code: "COUPON_NOT_VALID", title: "This coupon is not valid today." },
  AW102: { status: 409, code: "COUPON_BELOW_MINIMUM", title: "The booking is below the coupon's minimum value." },
  AW103: { status: 409, code: "COUPON_CUSTOMER_LIMIT", title: "This customer has already used this coupon." },
  AW110: { status: 409, code: "TOO_LATE_TO_REQUEST", title: "This item needs more notice before the start." },
  AW108: { status: 409, code: "NOT_ENOUGH_STOCK", title: "There is not enough stock for this sale." },
  AW109: { status: 409, code: "SALE_NOT_TODAY", title: "Only today's sales can be voided; refund older sales instead." },
  AW107: { status: 409, code: "PAYMENT_HAS_REFUNDS", title: "This payment has refunds and cannot be reversed." },
  AW106: { status: 409, code: "AUTOMATION_NOT_DUE", title: "This automated message is no longer due." },
  AW105: { status: 422, code: "NOT_IN_AUDIENCE", title: "The customer is not in this campaign's audience or has no marketing consent." },
  AW104: { status: 422, code: "PROMOTION_NO_PRICES", title: "The promotion does not overlap any price of the chosen pitches." },
  // Customer portal (migration 2600)
  AW111: { status: 409, code: "PHONE_TAKEN", title: "This phone number is already registered; contact reception." },
  AW112: { status: 409, code: "STAFF_CANNOT_JOIN", title: "Staff and partner accounts cannot join as customers." },
  AW113: { status: 409, code: "PHONE_LOCKED", title: "Upcoming bookings use the current phone number." },
  AW114: { status: 422, code: "OUTSIDE_BOOKING_WINDOW", title: "This date is outside the online booking window." },
  AW115: { status: 409, code: "TOO_MANY_BOOKINGS", title: "The limit of upcoming online bookings is reached." },
  AW118: { status: 409, code: "SENDING_OFF", title: "Sending is not switched on for this channel." },
  AW119: { status: 409, code: "ALREADY_SENT", title: "This message was already sent." },
  AW117: { status: 409, code: "ONLINE_PAYMENT_MODE", title: "This payment option is not available at this venue." },
  AW116: { status: 409, code: "TOO_LATE_TO_CANCEL", title: "This booking can no longer be cancelled online." },
  "22023": { status: 422, code: "VALIDATION_FAILED", title: "The request is invalid." },
  "22P02": { status: 422, code: "VALIDATION_FAILED", title: "The request is invalid." },
};

export const INTERNAL: ApiError = { status: 500, code: "INTERNAL", title: "Something went wrong." };

/** Extract a SQLSTATE from postgres.js / Drizzle errors (Drizzle wraps in `cause`). */
export function sqlStateOf(e: unknown): string | undefined {
  const err = e as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = err?.cause?.code ?? err?.code;
  return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : undefined;
}

export function mapDbError(e: unknown): ApiError {
  const state = sqlStateOf(e);
  return (state && MAP[state]) || INTERNAL;
}

/**
 * Translation key (under `bookingOps.errors`) for a database error: the API problem code in lowerCamelCase,
 * e.g. SLOT_UNAVAILABLE → slotUnavailable. Server Actions return keys, never raw database text.
 */
export function errorKey(e: unknown): string {
  return mapDbError(e).code.toLowerCase().replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

/** Transient errors worth one retry (serialization failure / deadlock). */
export function isRetryable(e: unknown): boolean {
  const s = sqlStateOf(e);
  return s === "40001" || s === "40P01";
}
