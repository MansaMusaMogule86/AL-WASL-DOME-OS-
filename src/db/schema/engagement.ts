/**
 * Drizzle mirror of migration 2200 (communications desk, loyalty, customer credits — D-056). SQL is the source of truth;
 * tests/db/schema-drift.test.ts fails on any divergence.
 */
import { bigint, boolean, char, integer, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { app } from "./organizations";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const org = () => uuid("organization_id").notNull();

export const messageTemplates = app.table("message_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  name: text("name").notNull(),
  channel: text("channel").notNull(),
  subject: text("subject"),
  bodyEn: text("body_en").notNull(),
  bodyAr: text("body_ar"),
  active: boolean("active").notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const communications = app.table("communications", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  academyId: uuid("academy_id"),
  contactId: uuid("contact_id"),
  contactName: text("contact_name"),
  contactPhone: text("contact_phone"),
  contactEmail: text("contact_email"),
  channel: text("channel").notNull(),
  direction: text("direction").notNull(),
  subject: text("subject"),
  body: text("body").notNull(),
  templateId: uuid("template_id"),
  customerId: uuid("customer_id"),
  campaignId: uuid("campaign_id"),
  automationKey: text("automation_key"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});

export const loyaltySettings = app.table("loyalty_settings", {
  organizationId: uuid("organization_id").primaryKey(),
  enabled: boolean("enabled").notNull(),
  pointsPerVisit: integer("points_per_visit").notNull(),
  silverAt: integer("silver_at").notNull(),
  goldAt: integer("gold_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const loyaltyRewards = app.table("loyalty_rewards", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar"),
  pointsCost: integer("points_cost").notNull(),
  description: text("description"),
  active: boolean("active").notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const loyaltyEntries = app.table("loyalty_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  customerId: uuid("customer_id").notNull(),
  points: integer("points").notNull(),
  kind: text("kind").notNull(),
  reason: text("reason").notNull(),
  rewardId: uuid("reward_id"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});

export const customerCreditEntries = app.table("customer_credit_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  customerId: uuid("customer_id").notNull(),
  kind: text("kind").notNull(),
  amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  method: text("method"),
  reference: text("reference"),
  reason: text("reason"),
  reversesId: uuid("reverses_id"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});
