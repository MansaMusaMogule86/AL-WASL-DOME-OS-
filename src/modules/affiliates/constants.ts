/** Affiliates & commissions (D-058) — shared enums (mirror the SQL check constraints). */
export const AFFILIATE_CATEGORIES = ["individual", "influencer", "football_organizer", "coach", "academy", "hotel", "school", "corporate", "agency"] as const;
export const AFFILIATE_STATUSES = ["active", "suspended", "terminated"] as const;
export const PAYOUT_METHODS = ["bank_transfer", "cash", "other"] as const;
