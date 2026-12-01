/**
 * Drizzle mirror of the affiliate migrations (D-058, 2300+). SQL is the source of truth;
 * tests/db/schema-drift.test.ts fails on any divergence.
 */
import { bigint, boolean, char, date, integer, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { app } from "./organizations";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const org = () => uuid("organization_id").notNull();

export const affiliates = app.table("affiliates", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  displayName: text("display_name").notNull(),
  category: text("category").notNull(),
  contactName: text("contact_name"),
  phone: text("phone"),
  email: text("email"),
  status: text("status").notNull(),
  payoutMethod: text("payout_method").notNull(),
  joinedOn: date("joined_on").notNull(),
  notes: text("notes"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const commissionRules = app.table("commission_rules", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  name: text("name").notNull(),
  scope: text("scope").notNull(),
  affiliateId: uuid("affiliate_id"),
  category: text("category"),
  active: boolean("active").notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const commissionRuleVersions = app.table("commission_rule_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  ruleId: uuid("rule_id").notNull(),
  version: integer("version").notNull(),
  kind: text("kind").notNull(),
  rateBps: integer("rate_bps"),
  amountMinor: bigint("amount_minor", { mode: "bigint" }),
  currency: char("currency", { length: 3 }).notNull(),
  appliesTo: text("applies_to").notNull(),
  capMinor: bigint("cap_minor", { mode: "bigint" }),
  minBaseMinor: bigint("min_base_minor", { mode: "bigint" }),
  vatBp: integer("vat_bp").notNull(),
  effectiveFrom: date("effective_from").notNull(),
  note: text("note"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});

export const affiliateLinks = app.table("affiliate_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  affiliateId: uuid("affiliate_id").notNull(),
  code: text("code").notNull(),
  campaign: text("campaign"),
  active: boolean("active").notNull(),
  expiresOn: date("expires_on"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const bookingReferrals = app.table("booking_referrals", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  bookingId: uuid("booking_id").notNull(),
  affiliateId: uuid("affiliate_id").notNull(),
  linkId: uuid("link_id").notNull(),
  note: text("note"),
  isDemo: boolean("is_demo").notNull(),
  recordedBy: uuid("recorded_by"),
  recordedAt: ts("recorded_at").notNull(),
});

export const commissions = app.table("commissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  affiliateId: uuid("affiliate_id").notNull(),
  bookingId: uuid("booking_id").notNull(),
  linkId: uuid("link_id"),
  ruleVersionId: uuid("rule_version_id").notNull(),
  baseMinor: bigint("base_minor", { mode: "bigint" }).notNull(),
  amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  status: text("status").notNull(),
  earnedOn: date("earned_on").notNull(),
  decidedBy: uuid("decided_by"),
  decidedAt: ts("decided_at"),
  rejectedReason: text("rejected_reason"),
  isDemo: boolean("is_demo").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const commissionAdjustments = app.table("commission_adjustments", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  commissionId: uuid("commission_id").notNull(),
  amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
  reason: text("reason").notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});

export const affiliateSettings = app.table("affiliate_settings", {
  organizationId: uuid("organization_id").primaryKey(),
  minPayoutMinor: bigint("min_payout_minor", { mode: "bigint" }).notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const affiliatePayouts = app.table("affiliate_payouts", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  number: text("number").notNull(),
  affiliateId: uuid("affiliate_id").notNull(),
  periodEnd: date("period_end").notNull(),
  totalMinor: bigint("total_minor", { mode: "bigint" }).notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  status: text("status").notNull(),
  createdBy: uuid("created_by").notNull(),
  firstApprovedBy: uuid("first_approved_by"),
  firstApprovedAt: ts("first_approved_at"),
  secondApprovedBy: uuid("second_approved_by"),
  secondApprovedAt: ts("second_approved_at"),
  paidOn: date("paid_on"),
  paidMethod: text("paid_method"),
  paidReference: text("paid_reference"),
  paidBy: uuid("paid_by"),
  cancelledReason: text("cancelled_reason"),
  isDemo: boolean("is_demo").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const affiliatePayoutItems = app.table("affiliate_payout_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  payoutId: uuid("payout_id").notNull(),
  commissionId: uuid("commission_id").notNull(),
  amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
  active: boolean("active").notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdAt: ts("created_at").notNull(),
});

export const partners = app.table("partners", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  status: text("status").notNull(),
  contactName: text("contact_name"),
  phone: text("phone"),
  email: text("email"),
  website: text("website"),
  agreementStart: date("agreement_start"),
  agreementEnd: date("agreement_end"),
  terms: text("terms"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const partnerOffers = app.table("partner_offers", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  partnerId: uuid("partner_id").notNull(),
  titleEn: text("title_en").notNull(),
  titleAr: text("title_ar"),
  offerType: text("offer_type").notNull(),
  percentBps: integer("percent_bps"),
  valueMinor: bigint("value_minor", { mode: "bigint" }),
  partnerPaysMinor: bigint("partner_pays_minor", { mode: "bigint" }),
  currency: char("currency", { length: 3 }).notNull(),
  requiresCode: boolean("requires_code").notNull(),
  validFrom: date("valid_from"),
  validTo: date("valid_to"),
  maxRedemptions: integer("max_redemptions"),
  terms: text("terms"),
  active: boolean("active").notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const voucherRedemptions = app.table("voucher_redemptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  offerId: uuid("offer_id").notNull(),
  partnerId: uuid("partner_id").notNull(),
  voucherCode: text("voucher_code"),
  bookingId: uuid("booking_id"),
  customerName: text("customer_name"),
  customerPhone: text("customer_phone"),
  discountMinor: bigint("discount_minor", { mode: "bigint" }).notNull(),
  receivableMinor: bigint("receivable_minor", { mode: "bigint" }).notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  note: text("note"),
  redeemedBy: uuid("redeemed_by"),
  redeemedAt: ts("redeemed_at").notNull(),
  voidedAt: ts("voided_at"),
  voidedBy: uuid("voided_by"),
  voidReason: text("void_reason"),
  isDemo: boolean("is_demo").notNull(),
});
