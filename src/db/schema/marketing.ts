/**
 * Drizzle mirror of the marketing migrations (D-059, 2410+). SQL is the source of truth;
 * tests/db/schema-drift.test.ts fails on any divergence.
 */
import { bigint, boolean, char, date, integer, smallint, text, time, timestamp, uuid } from "drizzle-orm/pg-core";
import { app } from "./organizations";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const org = () => uuid("organization_id").notNull();

export const coupons = app.table("coupons", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  percentBps: integer("percent_bps"),
  amountMinor: bigint("amount_minor", { mode: "bigint" }),
  capMinor: bigint("cap_minor", { mode: "bigint" }),
  minBookingMinor: bigint("min_booking_minor", { mode: "bigint" }),
  currency: char("currency", { length: 3 }).notNull(),
  validFrom: date("valid_from"),
  validTo: date("valid_to"),
  maxUses: integer("max_uses"),
  maxUsesPerCustomer: integer("max_uses_per_customer"),
  active: boolean("active").notNull(),
  notes: text("notes"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const couponRedemptions = app.table("coupon_redemptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  couponId: uuid("coupon_id").notNull(),
  bookingId: uuid("booking_id").notNull(),
  customerPhone: text("customer_phone"),
  bookingMinor: bigint("booking_minor", { mode: "bigint" }).notNull(),
  discountMinor: bigint("discount_minor", { mode: "bigint" }).notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  redeemedBy: uuid("redeemed_by"),
  redeemedAt: ts("redeemed_at").notNull(),
  voidedAt: ts("voided_at"),
  voidedBy: uuid("voided_by"),
  voidReason: text("void_reason"),
  isDemo: boolean("is_demo").notNull(),
});

export const promotions = app.table("promotions", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  percentBps: integer("percent_bps"),
  priceMinor: bigint("price_minor", { mode: "bigint" }),
  weekdays: smallint("weekdays").array().notNull(),
  startTime: time("start_time").notNull(),
  endTime: time("end_time").notNull(),
  validFrom: date("valid_from").notNull(),
  validTo: date("valid_to").notNull(),
  resourceIds: uuid("resource_ids").array().notNull(),
  status: text("status").notNull(),
  endedAt: ts("ended_at"),
  endedBy: uuid("ended_by"),
  endReason: text("end_reason"),
  notes: text("notes"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const campaigns = app.table("campaigns", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  name: text("name").notNull(),
  channel: text("channel").notNull(),
  segment: text("segment").notNull(),
  subject: text("subject"),
  body: text("body").notNull(),
  couponId: uuid("coupon_id"),
  status: text("status").notNull(),
  closedAt: ts("closed_at"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const automationRules = app.table("automation_rules", {
  organizationId: org(),
  kind: text("kind").notNull(),
  enabled: boolean("enabled").notNull(),
  body: text("body").notNull(),
  couponId: uuid("coupon_id"),
  isDemo: boolean("is_demo").notNull(),
  updatedBy: uuid("updated_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const automationSkips = app.table("automation_skips", {
  organizationId: org(),
  automationKey: text("automation_key").notNull(),
  skippedBy: uuid("skipped_by"),
  skippedAt: ts("skipped_at").notNull(),
  isDemo: boolean("is_demo").notNull(),
});
