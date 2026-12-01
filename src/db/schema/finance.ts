/**
 * Drizzle mirror of the finance migrations (D-060, 2500+). SQL is the source of truth;
 * tests/db/schema-drift.test.ts fails on any divergence. All writes go through the SQL functions.
 */
import { bigint, boolean, char, date, integer, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { app } from "./organizations";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const org = () => uuid("organization_id").notNull();
const money = (name: string) => bigint(name, { mode: "bigint" });

export const financeSettings = app.table("finance_settings", {
  organizationId: uuid("organization_id").primaryKey(),
  refundApprovalMinor: money("refund_approval_minor").notNull(),
  cashVarianceMinor: money("cash_variance_minor").notNull(),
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

export const products = app.table("products", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  kind: text("kind").notNull(),
  sku: text("sku"),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar"),
  category: text("category"),
  priceMinor: money("price_minor").notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  trackStock: boolean("track_stock").notNull(),
  reorderLevel: integer("reorder_level"),
  active: boolean("active").notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
  requestable: boolean("requestable").notNull(),
  priceOnRequest: boolean("price_on_request").notNull(),
  leadTimeHours: integer("lead_time_hours"),
  description: text("description"),
});

export const stockMovements = app.table("stock_movements", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  productId: uuid("product_id").notNull(),
  quantity: integer("quantity").notNull(),
  reason: text("reason").notNull(),
  unitCostMinor: money("unit_cost_minor"),
  saleId: uuid("sale_id"),
  note: text("note"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});

export const posSales = app.table("pos_sales", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  number: text("number").notNull(),
  bookingId: uuid("booking_id"),
  customerId: uuid("customer_id"),
  totalMinor: money("total_minor").notNull(),
  vatMinor: money("vat_minor").notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  status: text("status").notNull(),
  voidReason: text("void_reason"),
  voidedBy: uuid("voided_by"),
  voidedAt: ts("voided_at"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});

export const posSaleLines = app.table("pos_sale_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  saleId: uuid("sale_id").notNull(),
  productId: uuid("product_id"),
  description: text("description").notNull(),
  quantity: integer("quantity").notNull(),
  unitPriceMinor: money("unit_price_minor").notNull(),
  vatRateBp: smallint("vat_rate_bp").notNull(),
  totalMinor: money("total_minor").notNull(),
  vatMinor: money("vat_minor").notNull(),
});

export const expenses = app.table("expenses", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  number: text("number").notNull(),
  expenseDate: date("expense_date").notNull(),
  category: text("category").notNull(),
  supplier: text("supplier").notNull(),
  supplierTrn: text("supplier_trn"),
  description: text("description"),
  supplierInvoice: text("supplier_invoice"),
  totalMinor: money("total_minor").notNull(),
  vatMinor: money("vat_minor").notNull(),
  netMinor: money("net_minor").notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  method: text("method").notNull(),
  paidFromDrawer: boolean("paid_from_drawer").notNull(),
  status: text("status").notNull(),
  voidReason: text("void_reason"),
  voidedBy: uuid("voided_by"),
  voidedAt: ts("voided_at"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});

export const cashSessions = app.table("cash_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  register: text("register").notNull(),
  openedBy: uuid("opened_by").notNull(),
  openedAt: ts("opened_at").notNull(),
  floatMinor: money("float_minor").notNull(),
  closedBy: uuid("closed_by"),
  closedAt: ts("closed_at"),
  countedMinor: money("counted_minor"),
  expectedMinor: money("expected_minor"),
  varianceMinor: money("variance_minor"),
  closeNote: text("close_note"),
  status: text("status").notNull(),
  approvedBy: uuid("approved_by"),
  approvedAt: ts("approved_at"),
  approvalNote: text("approval_note"),
  isDemo: boolean("is_demo").notNull(),
});

export const serviceRequests = app.table("service_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  partyId: uuid("party_id"),
  eventId: uuid("event_id"),
  gameId: uuid("game_id"),
  bookingId: uuid("booking_id"),
  productId: uuid("product_id"),
  itemName: text("item_name").notNull(),
  quantity: integer("quantity").notNull(),
  unitPriceMinor: money("unit_price_minor"),
  notes: text("notes"),
  neededAt: ts("needed_at").notNull(),
  status: text("status").notNull(),
  source: text("source").notNull(),
  decisionNote: text("decision_note"),
  requestedBy: uuid("requested_by"),
  decidedBy: uuid("decided_by"),
  decidedAt: ts("decided_at"),
  deliveredAt: ts("delivered_at"),
  saleId: uuid("sale_id"),
  isDemo: boolean("is_demo").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});
