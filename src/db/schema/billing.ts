/**
 * Drizzle mirror of migration 2100 (academy billing, D-055). SQL is the source of truth;
 * tests/db/schema-drift.test.ts fails on any divergence. All writes go through the SQL functions.
 */
import { bigint, boolean, char, date, integer, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { app } from "./organizations";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const org = () => uuid("organization_id").notNull();
const money = (name: string) => bigint(name, { mode: "bigint" });

export const documentSequences = app.table("document_sequences", {
  organizationId: org(),
  docType: text("doc_type").notNull(),
  year: integer("year").notNull(),
  nextValue: integer("next_value").notNull(),
});

export const invoices = app.table("invoices", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  academyId: uuid("academy_id"),
  bookingId: uuid("booking_id"),
  customerId: uuid("customer_id"),
  billToTrn: text("bill_to_trn"),
  contractId: uuid("contract_id"),
  number: text("number"),
  status: text("status").notNull(),
  issueDate: date("issue_date"),
  dueDate: date("due_date").notNull(),
  periodStart: date("period_start"),
  periodEnd: date("period_end"),
  billToName: text("bill_to_name"),
  supplierTrn: text("supplier_trn"),
  currency: char("currency", { length: 3 }).notNull(),
  subtotalMinor: money("subtotal_minor").notNull(),
  vatMinor: money("vat_minor").notNull(),
  totalMinor: money("total_minor").notNull(),
  notes: text("notes"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  issuedBy: uuid("issued_by"),
  issuedAt: ts("issued_at"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const invoiceLines = app.table("invoice_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  invoiceId: uuid("invoice_id").notNull(),
  position: smallint("position").notNull(),
  description: text("description").notNull(),
  quantity: integer("quantity").notNull(),
  unitPriceMinor: money("unit_price_minor").notNull(),
  vatRateBp: smallint("vat_rate_bp").notNull(),
  netMinor: money("net_minor").notNull(),
  vatMinor: money("vat_minor").notNull(),
  totalMinor: money("total_minor").notNull(),
  createdAt: ts("created_at").notNull(),
  vatInclusive: boolean("vat_inclusive").notNull(),
});

export const payments = app.table("payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  academyId: uuid("academy_id"),
  bookingId: uuid("booking_id"),
  customerId: uuid("customer_id"),
  saleId: uuid("sale_id"),
  receiptNumber: text("receipt_number").notNull(),
  method: text("method").notNull(),
  amountMinor: money("amount_minor").notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  receivedOn: date("received_on").notNull(),
  reference: text("reference"),
  notes: text("notes"),
  status: text("status").notNull(),
  reversedReason: text("reversed_reason"),
  reversedBy: uuid("reversed_by"),
  reversedAt: ts("reversed_at"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});

export const paymentAllocations = app.table("payment_allocations", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  paymentId: uuid("payment_id").notNull(),
  invoiceId: uuid("invoice_id").notNull(),
  amountMinor: money("amount_minor").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});

export const creditNotes = app.table("credit_notes", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  invoiceId: uuid("invoice_id").notNull(),
  number: text("number").notNull(),
  issueDate: date("issue_date").notNull(),
  reason: text("reason").notNull(),
  netMinor: money("net_minor").notNull(),
  vatMinor: money("vat_minor").notNull(),
  totalMinor: money("total_minor").notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});
