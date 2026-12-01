/** Drizzle mirror of migration 2600 (customer portal, D-064). SQL is the source of truth. */
import { boolean, integer, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { app } from "./organizations";

export const portalSettings = app.table("portal_settings", {
  organizationId: uuid("organization_id").primaryKey(),
  enabled: boolean("enabled").notNull(),
  bookingDays: integer("booking_days").notNull(),
  maxActive: integer("max_active").notNull(),
  cancelHours: integer("cancel_hours").notNull(),
  welcomeEn: text("welcome_en"),
  welcomeAr: text("welcome_ar"),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull(),
});
