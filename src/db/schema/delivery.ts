/** Drizzle mirror of migration 2620 (message delivery, D-066). SQL is the source of truth. */
import { boolean, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { app } from "./organizations";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const deliverySettings = app.table("delivery_settings", {
  organizationId: uuid("organization_id").primaryKey(),
  emailEnabled: boolean("email_enabled").notNull(),
  whatsappEnabled: boolean("whatsapp_enabled").notNull(),
  bookingConfirmations: boolean("booking_confirmations").notNull(),
  whatsappTemplate: text("whatsapp_template"),
  whatsappTemplateLang: text("whatsapp_template_lang").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const messageDeliveries = app.table("message_deliveries", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  communicationId: uuid("communication_id").notNull(),
  provider: text("provider").notNull(),
  status: text("status").notNull(),
  providerMessageId: text("provider_message_id"),
  error: text("error"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});
