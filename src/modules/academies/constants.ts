/** Academy enums (mirror the CHECK constraints in migration 0900). Safe for client and server code. */
export const ACADEMY_CATEGORIES = [
  "football_academy", "international_football_academy", "sports_academy", "camp_operator", "other",
] as const;
export const RELATIONSHIP_STATUSES = [
  "prospective", "unverified", "venue_associated", "active_tenant", "seasonal_operator", "inactive",
] as const;
export const VERIFICATION_STATUSES = ["unverified", "partially_verified", "verified", "conflicting", "unreachable"] as const;
export const PIPELINE_STAGES = [
  "research_lead", "contact_identified", "qualified", "proposal_prepared", "negotiation",
  "contract_pending", "contract_approved", "active", "renewal", "inactive",
] as const;
export const CONTACT_ROLES = ["owner", "manager", "coach", "accountant", "representative", "other"] as const;
export const SOURCE_TYPES = [
  "official_website", "location_page", "social_media", "playo_photo", "client_statement", "research_brief", "other",
] as const;
export const SOURCE_OUTCOMES = [
  "confirmed", "partially_confirmed", "not_found", "conflicting", "unreachable", "not_checked",
] as const;
