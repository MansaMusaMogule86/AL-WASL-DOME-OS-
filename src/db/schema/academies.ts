/**
 * Drizzle mirror of migration 0900 (academy directory, D-045). SQL is the source of truth;
 * tests/db/schema-drift.test.ts fails on any divergence.
 */
import { boolean, date, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import {
  ACADEMY_CATEGORIES, CONTACT_ROLES, PIPELINE_STAGES, RELATIONSHIP_STATUSES, SOURCE_OUTCOMES, SOURCE_TYPES,
  VERIFICATION_STATUSES,
} from "@/modules/academies/constants";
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
