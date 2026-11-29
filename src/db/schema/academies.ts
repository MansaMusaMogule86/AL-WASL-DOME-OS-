/**
 * Drizzle mirror of migration 0900 (academy directory, D-045). SQL is the source of truth;
 * tests/db/schema-drift.test.ts fails on any divergence.
 */
import { bigint, boolean, char, date, integer, smallint, text, time, timestamp, uuid } from "drizzle-orm/pg-core";
import {
  ACADEMY_CATEGORIES, CONTACT_ROLES, PIPELINE_STAGES, RELATIONSHIP_STATUSES, SOURCE_OUTCOMES, SOURCE_TYPES,
  VERIFICATION_STATUSES,
} from "@/modules/academies/constants";
import { BILLING_BASES, CAMP_STATUSES, CONTRACT_STATUSES } from "@/modules/academies/operations";
import { app } from "./organizations";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const academies = app.table("academies", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  slug: text("slug").notNull(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar"),
  legalName: text("legal_name"),
  category: text("category", { enum: ACADEMY_CATEGORIES }).notNull(),
  relationshipStatus: text("relationship_status", { enum: RELATIONSHIP_STATUSES }).notNull(),
  verificationStatus: text("verification_status", { enum: VERIFICATION_STATUSES }).notNull(),
  pipelineStage: text("pipeline_stage", { enum: PIPELINE_STAGES }).notNull(),
  website: text("website"),
  email: text("email"),
  phone: text("phone"),
  locationNote: text("location_note"),
  programs: text("programs").array().notNull(),
  advertisedAgeMin: smallint("advertised_age_min"),
  advertisedAgeMax: smallint("advertised_age_max"),
  advertisedWeekdays: smallint("advertised_weekdays").array().notNull(),
  advertisedHours: text("advertised_hours"),
  accountManagerId: uuid("account_manager_id"),
  color: text("color"),
  logoMode: text("logo_mode").notNull(),
  logoStoragePath: text("logo_storage_path"),
  notes: text("notes"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  archivedAt: ts("archived_at"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const academyContacts = app.table("academy_contacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  academyId: uuid("academy_id").notNull(),
  fullName: text("full_name").notNull(),
  role: text("role", { enum: CONTACT_ROLES }).notNull(),
  email: text("email"),
  phone: text("phone"),
  isPrimary: boolean("is_primary").notNull(),
  notes: text("notes"),
  isDemo: boolean("is_demo").notNull(),
  archivedAt: ts("archived_at"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const academyVerificationSources = app.table("academy_verification_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  academyId: uuid("academy_id").notNull(),
  sourceType: text("source_type", { enum: SOURCE_TYPES }).notNull(),
  url: text("url"),
  checkedOn: date("checked_on"),
  outcome: text("outcome", { enum: SOURCE_OUTCOMES }).notNull(),
  summary: text("summary").notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});

// ---------------------------------------------------------------- migration 1200 (D-048)
export const academySettings = app.table("academy_settings", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  renewalReminderDays: smallint("renewal_reminder_days").notNull(),
  defaultSessionMinutes: integer("default_session_minutes").notNull(),
  defaultResourceId: uuid("default_resource_id"),
  managersCanApprove: boolean("managers_can_approve").notNull(),
  showAdvertisedSchedules: boolean("show_advertised_schedules").notNull(),
  updatedBy: uuid("updated_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const academyContracts = app.table("academy_contracts", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  academyId: uuid("academy_id").notNull(),
  reference: text("reference").notNull(),
  title: text("title").notNull(),
  status: text("status", { enum: CONTRACT_STATUSES }).notNull(),
  version: integer("version").notNull(),
  supersedesId: uuid("supersedes_id"),
  startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on").notNull(),
  billingBasis: text("billing_basis", { enum: BILLING_BASES }).notNull(),
  rateMinor: bigint("rate_minor", { mode: "bigint" }),
  depositMinor: bigint("deposit_minor", { mode: "bigint" }),
  currency: char("currency", { length: 3 }).notNull(),
  holidayDates: date("holiday_dates").array().notNull(),
  termsNotes: text("terms_notes"),
  approvedBy: uuid("approved_by"),
  approvedAt: ts("approved_at"),
  statusReason: text("status_reason"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const academyContractSlots = app.table("academy_contract_slots", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  contractId: uuid("contract_id").notNull(),
  resourceId: uuid("resource_id").notNull(),
  weekday: smallint("weekday").notNull(),
  startTime: time("start_time").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  removedAt: ts("removed_at"),
  createdAt: ts("created_at").notNull(),
});

export const academyCamps = app.table("academy_camps", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  academyId: uuid("academy_id").notNull(),
  name: text("name").notNull(),
  status: text("status", { enum: CAMP_STATUSES }).notNull(),
  startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on").notNull(),
  weekdays: smallint("weekdays").array().notNull(),
  startTime: time("start_time").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  resourceId: uuid("resource_id").notNull(),
  capacity: integer("capacity"),
  ageMin: smallint("age_min"),
  ageMax: smallint("age_max"),
  notes: text("notes"),
  statusReason: text("status_reason"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});
