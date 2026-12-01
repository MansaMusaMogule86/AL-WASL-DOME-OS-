/**
 * Drizzle mirror of migration 1700 (customers & memberships, D-052). SQL is the source of truth;
 * tests/db/schema-drift.test.ts fails on any divergence.
 */
import { bigint, boolean, char, date, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { app } from "./organizations";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const org = () => uuid("organization_id").notNull();

export const customers = app.table("customers", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  fullName: text("full_name").notNull(),
  phone: text("phone"),
  email: text("email"),
  dateOfBirth: date("date_of_birth"),
  notes: text("notes"),
  marketingConsent: boolean("marketing_consent").notNull(),
  consentAt: ts("consent_at"),
  status: text("status").notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
  /** D-064: portal account linked to this CRM row. */
  userId: uuid("user_id"),
});

export const membershipPlans = app.table("membership_plans", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar"),
  billingPeriod: text("billing_period").notNull(),
  priceMinor: bigint("price_minor", { mode: "bigint" }),
  currency: char("currency", { length: 3 }).notNull(),
  bookingWindowDays: smallint("booking_window_days").notNull(),
  freeHoursPerMonth: smallint("free_hours_per_month").notNull(),
  guestPassesPerMonth: smallint("guest_passes_per_month").notNull(),
  memberOnlyGames: boolean("member_only_games").notNull(),
  partyPriority: boolean("party_priority").notNull(),
  perksNote: text("perks_note"),
  color: text("color"),
  active: boolean("active").notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const memberships = app.table("memberships", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  customerId: uuid("customer_id").notNull(),
  planId: uuid("plan_id").notNull(),
  cardNumber: text("card_number").notNull(),
  startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on").notNull(),
  status: text("status").notNull(),
  cancelReason: text("cancel_reason"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const membershipCards = app.table("membership_cards", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  membershipId: uuid("membership_id").notNull(),
  cardUid: text("card_uid").notNull(),
  status: text("status").notNull(),
  blockedReason: text("blocked_reason"),
  issuedBy: uuid("issued_by"),
  issuedAt: ts("issued_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const membershipUsage = app.table("membership_usage", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  membershipId: uuid("membership_id").notNull(),
  kind: text("kind").notNull(),
  quantity: smallint("quantity").notNull(),
  usedOn: date("used_on").notNull(),
  note: text("note"),
  voidedAt: ts("voided_at"),
  voidReason: text("void_reason"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});

// ---- migration 1800 (D-053)
export const packageProducts = app.table("package_products", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar"),
  kind: text("kind").notNull(),
  sessions: smallint("sessions").notNull(),
  validDays: smallint("valid_days").notNull(),
  priceMinor: bigint("price_minor", { mode: "bigint" }),
  currency: char("currency", { length: 3 }).notNull(),
  active: boolean("active").notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const customerPackages = app.table("customer_packages", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  customerId: uuid("customer_id").notNull(),
  productId: uuid("product_id").notNull(),
  sessionsTotal: smallint("sessions_total").notNull(),
  startsOn: date("starts_on").notNull(),
  expiresOn: date("expires_on").notNull(),
  status: text("status").notNull(),
  cancelReason: text("cancel_reason"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const packageRedemptions = app.table("package_redemptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  customerPackageId: uuid("customer_package_id").notNull(),
  quantity: smallint("quantity").notNull(),
  note: text("note"),
  redeemedOn: date("redeemed_on").notNull(),
  voidedAt: ts("voided_at"),
  voidReason: text("void_reason"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});

export const customerGuardians = app.table("customer_guardians", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  guardianId: uuid("guardian_id").notNull(),
  dependentId: uuid("dependent_id").notNull(),
  relation: text("relation").notNull(),
  canPickUp: boolean("can_pick_up").notNull(),
  active: boolean("active").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});
