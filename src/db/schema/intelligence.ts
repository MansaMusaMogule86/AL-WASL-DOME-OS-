/** Drizzle mirror of migration 2570 (Al Wasl Intelligence, D-062). SQL is the source of truth. */
import { bigint, boolean, integer, jsonb, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { app } from "./organizations";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const org = () => uuid("organization_id").notNull();

export const aiConversations = app.table("ai_conversations", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  userId: uuid("user_id").notNull(),
  title: text("title").notNull(),
  messages: jsonb("messages").notNull(),
  inputTokens: bigint("input_tokens", { mode: "bigint" }).notNull(),
  outputTokens: bigint("output_tokens", { mode: "bigint" }).notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const aiToolExecutions = app.table("ai_tool_executions", {
  id: bigint("id", { mode: "bigint" }).primaryKey().generatedAlwaysAsIdentity(),
  organizationId: org(),
  userId: uuid("user_id").notNull(),
  conversationId: uuid("conversation_id"),
  tool: text("tool").notNull(),
  kind: text("kind").notNull(),
  args: jsonb("args").notNull(),
  ok: boolean("ok").notNull(),
  error: text("error"),
  rowCount: integer("row_count"),
  latencyMs: integer("latency_ms").notNull(),
  createdAt: ts("created_at").notNull(),
});

export const aiActionProposals = app.table("ai_action_proposals", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  userId: uuid("user_id").notNull(),
  conversationId: uuid("conversation_id"),
  tool: text("tool").notNull(),
  args: jsonb("args").notNull(),
  summary: jsonb("summary").notNull(),
  status: text("status").notNull(),
  result: jsonb("result"),
  error: text("error"),
  expiresAt: ts("expires_at").notNull(),
  decidedAt: ts("decided_at"),
  isDemo: boolean("is_demo").notNull(),
  createdAt: ts("created_at").notNull(),
});
