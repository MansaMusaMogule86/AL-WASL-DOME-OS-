/**
 * Drizzle mirror of Phase 02 migrations (0600–0800). SQL is the source of truth;
 * tests/db/schema-drift.test.ts fails on any divergence. Writes to booking
 * tables go through SQL functions only (src/modules/bookings/server).
 */
import { bigint, boolean, char, customType, date, integer, primaryKey, smallint, text, time, timestamp, uuid } from "drizzle-orm/pg-core";
import { app } from "./organizations";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
/** tstzrange as returned by postgres.js: '["2026-12-01 14:00:00+00","2026-12-01 15:00:00+00")' */
const tstzrange = customType<{ data: string }>({ dataType: () => "tstzrange" });

export const sports = app.table("sports", {
  key: text("key").primaryKey(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar").notNull(),
});

export const facilities = app.table("facilities", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  venueId: uuid("venue_id").notNull(),
  sportKey: text("sport_key").notNull(),
  category: text("category").notNull(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar").notNull(),
  displayOrder: integer("display_order").notNull(),
  status: text("status", { enum: ["active", "inactive"] }).notNull(),
  isDemo: boolean("is_demo").notNull(),
  archivedAt: ts("archived_at"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const physicalUnits = app.table("physical_units", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  venueId: uuid("venue_id").notNull(),
  code: text("code").notNull(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar").notNull(),
  status: text("status", { enum: ["active", "out_of_service"] }).notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const facilityResources = app.table("facility_resources", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  facilityId: uuid("facility_id").notNull(),
  code: text("code").notNull(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar").notNull(),
  capacityPlayers: integer("capacity_players"),
  slotMinutes: integer("slot_minutes").notNull(),
  minDurationMinutes: integer("min_duration_minutes").notNull(),
  maxDurationMinutes: integer("max_duration_minutes").notNull(),
  bufferMinutes: integer("buffer_minutes").notNull(),
  isOnlineBookable: boolean("is_online_bookable").notNull(),
  status: text("status", { enum: ["active", "inactive"] }).notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const facilityResourceMappings = app.table(
  "facility_resource_mappings",
  {
    organizationId: uuid("organization_id").notNull(),
    resourceId: uuid("resource_id").notNull(),
    physicalUnitId: uuid("physical_unit_id").notNull(),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.resourceId, t.physicalUnitId] })],
);

export const operatingHours = app.table("operating_hours", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  venueId: uuid("venue_id").notNull(),
  weekday: smallint("weekday").notNull(),
  opensAt: time("opens_at").notNull(),
  closesAt: time("closes_at").notNull(),
  closesNextDay: boolean("closes_next_day").notNull(),
  validFrom: date("valid_from").notNull(),
  validTo: date("valid_to"),
  createdAt: ts("created_at").notNull(),
});

export const availabilityRules = app.table("availability_rules", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  venueId: uuid("venue_id").notNull(),
  resourceId: uuid("resource_id"),
  kind: text("kind", { enum: ["closed"] }).notNull(),
  period: tstzrange("period").notNull(),
  reason: text("reason").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});

export const pricingRules = app.table("pricing_rules", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  resourceId: uuid("resource_id").notNull(),
  name: text("name").notNull(),
  priority: integer("priority").notNull(),
  weekdays: smallint("weekdays").array().notNull(),
  startTime: time("start_time").notNull(),
  endTime: time("end_time").notNull(),
  validFrom: date("valid_from").notNull(),
  validTo: date("valid_to"),
  channel: text("channel", { enum: ["any", "online", "reception"] }).notNull(),
  pricePerSlotMinor: bigint("price_per_slot_minor", { mode: "bigint" }).notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  taxInclusive: boolean("tax_inclusive").notNull(),
  isPeak: boolean("is_peak").notNull(),
  status: text("status", { enum: ["active", "inactive"] }).notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
  promotionId: uuid("promotion_id"),
  promotionBaseRuleId: uuid("promotion_base_rule_id"),
});

export const recurringBookings = app.table("recurring_bookings", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  resourceId: uuid("resource_id").notNull(),
  kind: text("kind", { enum: ["customer", "academy", "internal"] }).notNull(),
  weekday: smallint("weekday").notNull(),
  startTime: time("start_time").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  intervalWeeks: smallint("interval_weeks").notNull(),
  validFrom: date("valid_from").notNull(),
  validTo: date("valid_to").notNull(),
  contactName: text("contact_name"),
  contactPhone: text("contact_phone"),
  notes: text("notes"),
  status: text("status", { enum: ["active", "ended", "cancelled"] }).notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  // Migration 1200 (D-048): which academy contract slot or camp a series was allocated for.
  academyContractId: uuid("academy_contract_id"),
  academyContractSlotId: uuid("academy_contract_slot_id"),
  academyCampId: uuid("academy_camp_id"),
});

export const BOOKING_STATUSES = [
  "held",
  "pending_payment",
  "confirmed",
  "checked_in",
  "completed",
  "cancelled",
  "no_show",
  "expired",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const bookings = app.table("bookings", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  reference: text("reference").notNull(),
  kind: text("kind", {
    enum: ["customer", "maintenance", "academy", "event", "game", "internal", "external_channel"],
  }).notNull(),
  resourceId: uuid("resource_id").notNull(),
  period: tstzrange("period").notNull(),
  status: text("status", { enum: BOOKING_STATUSES }).notNull(),
  holdExpiresAt: ts("hold_expires_at"),
  channel: text("channel", { enum: ["reception", "online", "phone", "partner", "playo", "api"] }).notNull(),
  contactName: text("contact_name"),
  contactPhone: text("contact_phone"),
  externalRef: text("external_ref"),
  idempotencyKey: text("idempotency_key"),
  priceTotalMinor: bigint("price_total_minor", { mode: "bigint" }).notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  notes: text("notes"),
  recurringBookingId: uuid("recurring_booking_id"),
  movedFromBookingId: uuid("moved_from_booking_id"),
  createdBy: uuid("created_by"),
  cancelledAt: ts("cancelled_at"),
  cancelledBy: uuid("cancelled_by"),
  cancellationReason: text("cancellation_reason"),
  isDemo: boolean("is_demo").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const bookingResourceAllocations = app.table(
  "booking_resource_allocations",
  {
    organizationId: uuid("organization_id").notNull(),
    bookingId: uuid("booking_id").notNull(),
    physicalUnitId: uuid("physical_unit_id").notNull(),
    period: tstzrange("period").notNull(),
    active: boolean("active").notNull(),
  },
  (t) => [primaryKey({ columns: [t.bookingId, t.physicalUnitId] })],
);

export const bookingItems = app.table("booking_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  bookingId: uuid("booking_id").notNull(),
  kind: text("kind", { enum: ["slot", "addon", "discount", "fee"] }).notNull(),
  description: text("description").notNull(),
  slotStart: ts("slot_start"),
  quantity: integer("quantity").notNull(),
  unitPriceMinor: bigint("unit_price_minor", { mode: "bigint" }).notNull(),
  totalMinor: bigint("total_minor", { mode: "bigint" }).notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  taxInclusive: boolean("tax_inclusive").notNull(),
  pricingRuleId: uuid("pricing_rule_id"),
  createdAt: ts("created_at").notNull(),
});

export const bookingStatusHistory = app.table("booking_status_history", {
  id: bigint("id", { mode: "bigint" }).primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  bookingId: uuid("booking_id").notNull(),
  fromStatus: text("from_status"),
  toStatus: text("to_status").notNull(),
  changedAt: ts("changed_at").notNull(),
  changedBy: uuid("changed_by"),
  reason: text("reason"),
});
