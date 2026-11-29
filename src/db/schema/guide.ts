/**
 * Drizzle mirror of migration 1100 (Al Wasl guide / tutorials). SQL is the source of truth;
 * tests/db/schema-drift.test.ts fails on any divergence.
 */
import { boolean, integer, numeric, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { app } from "./organizations";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const userTutorialProgress = app.table("user_tutorial_progress", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  userId: uuid("user_id").notNull(),
  tutorialId: text("tutorial_id").notNull(),
  tutorialVersion: text("tutorial_version").notNull(),
  status: text("status", { enum: ["not_started", "in_progress", "completed", "skipped", "dismissed"] }).notNull(),
  currentStepIndex: smallint("current_step_index").notNull(),
  completedStepIds: text("completed_step_ids").array().notNull(),
  skippedStepIds: text("skipped_step_ids").array().notNull(),
  startedAt: ts("started_at"),
  lastActivityAt: ts("last_activity_at").notNull(),
  completedAt: ts("completed_at"),
  durationSeconds: integer("duration_seconds"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const tutorialPreferences = app.table("tutorial_preferences", {
  organizationId: uuid("organization_id").notNull(),
  userId: uuid("user_id").notNull(),
  dismissedWelcomeVersion: text("dismissed_welcome_version"),
  narrationEnabled: boolean("narration_enabled").notNull(),
  narrationRate: numeric("narration_rate", { precision: 3, scale: 2 }).notNull(),
  narrationVoice: text("narration_voice"),
  autoAdvanceSeconds: smallint("auto_advance_seconds").notNull(),
  updatedAt: ts("updated_at").notNull(),
});
