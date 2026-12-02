/** Drizzle mirror of migration 2600 (customer portal, D-064). SQL is the source of truth. */
import { bigint, boolean, char, integer, text, timestamp, uuid } from "drizzle-orm/pg-core";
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
  /** D-065 */
  onlinePayment: text("online_payment").notNull(),
  paymentHoldMinutes: integer("payment_hold_minutes").notNull(),
});

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/** D-065: Stripe Checkout sessions for booking balances (migration 2610). */
export const onlinePayments = app.table("online_payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  bookingId: uuid("booking_id").notNull(),
  customerId: uuid("customer_id"),
  provider: text("provider").notNull(),
  providerSessionId: text("provider_session_id"),
  checkoutUrl: text("checkout_url"),
  amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  status: text("status").notNull(),
  expiresAt: ts("expires_at"),
  paidAt: ts("paid_at"),
  paymentId: uuid("payment_id"),
  providerPaymentRef: text("provider_payment_ref"),
  providerEventId: text("provider_event_id"),
  needsRefund: boolean("needs_refund").notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});
