/**
 * Drizzle mirror of the affiliate migrations (D-058, 2300+). SQL is the source of truth;
 * tests/db/schema-drift.test.ts fails on any divergence.
 */
import { boolean, date, text, timestamp, uuid } from "drizzle-orm/pg-core";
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
