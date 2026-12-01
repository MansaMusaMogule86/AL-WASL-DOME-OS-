/**
 * Drizzle mirror of the finance migrations (D-060, 2500+). SQL is the source of truth;
 * tests/db/schema-drift.test.ts fails on any divergence. All writes go through the SQL functions.
 */
import { bigint, boolean, char, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { app } from "./organizations";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const org = () => uuid("organization_id").notNull();
const money = (name: string) => bigint(name, { mode: "bigint" });

export const financeSettings = app.table("finance_settings", {
  organizationId: uuid("organization_id").primaryKey(),
  refundApprovalMinor: money("refund_approval_minor").notNull(),
  updatedBy: uuid("updated_by"),
  updatedAt: ts("updated_at").notNull(),
});

export const refunds = app.table("refunds", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  number: text("number").notNull(),
  paymentId: uuid("payment_id").notNull(),
  invoiceId: uuid("invoice_id"),
  creditNoteId: uuid("credit_note_id"),
  amountMinor: money("amount_minor").notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  method: text("method").notNull(),
  reason: text("reason").notNull(),
  status: text("status").notNull(),
  requestedBy: uuid("requested_by"),
  requestedAt: ts("requested_at").notNull(),
  decidedBy: uuid("decided_by"),
  decidedAt: ts("decided_at"),
  decisionNote: text("decision_note"),
  isDemo: boolean("is_demo").notNull(),
});
