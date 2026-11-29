/**
 * Drizzle mirror of migration 1400 (in-app notifications, D-049). SQL is the source of truth;
 * tests/db/schema-drift.test.ts fails on any divergence.
 */
import { bigint, boolean, jsonb, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { NOTIFICATION_CATEGORIES } from "@/modules/notifications/catalogue";
import { app } from "./organizations";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });


export const notifications = app.table("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  recipientUserId: uuid("recipient_user_id").notNull(),
  category: text("category", { enum: NOTIFICATION_CATEGORIES }).notNull(),
  kind: text("kind").notNull(),
  severity: text("severity", { enum: ["info", "success", "warning", "critical"] }).notNull(),
  params: jsonb("params").notNull(),
  entityType: text("entity_type"),
  entityId: text("entity_id"),
  linkPath: text("link_path"),
  actorUserId: uuid("actor_user_id"),
  sourceAuditId: bigint("source_audit_id", { mode: "bigint" }),
  readAt: ts("read_at"),
  isDemo: boolean("is_demo").notNull(),
  createdAt: ts("created_at").notNull(),
});

export const notificationPreferences = app.table("notification_preferences", {
  organizationId: uuid("organization_id").notNull(),
  userId: uuid("user_id").notNull(),
  category: text("category", { enum: NOTIFICATION_CATEGORIES }).notNull(),
  channel: text("channel", { enum: ["in_app"] }).notNull(),
  enabled: boolean("enabled").notNull(),
  updatedAt: ts("updated_at").notNull(),
});
