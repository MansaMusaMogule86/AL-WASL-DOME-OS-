/**
 * Drizzle mirror of supabase/migrations (Phase 01).
 * SQL migrations are the source of truth; tests/db/schema-drift.test.ts fails
 * if this file and the database disagree.
 */
import {
  bigint,
  boolean,
  char,
  customType,
  date,
  integer,
  jsonb,
  numeric,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const app = pgSchema("app");

const citext = customType<{ data: string }>({ dataType: () => "citext" });
const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const organizations = app.table("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: citext("slug").notNull(),
  legalName: text("legal_name").notNull(),
  displayNameEn: text("display_name_en").notNull(),
  displayNameAr: text("display_name_ar").notNull(),
  defaultCurrency: char("default_currency", { length: 3 }).notNull(),
  timezone: text("timezone").notNull(),
  trn: text("trn"),
  status: text("status", { enum: ["active", "suspended", "closed"] }).notNull(),
  isDemo: boolean("is_demo").notNull(),
  mfaExempt: boolean("mfa_exempt").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const venues = app.table("venues", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar").notNull(),
  addressEn: text("address_en"),
  addressAr: text("address_ar"),
  latitude: numeric("latitude", { precision: 9, scale: 6 }),
  longitude: numeric("longitude", { precision: 9, scale: 6 }),
  timezone: text("timezone"),
  status: text("status", { enum: ["active", "inactive"] }).notNull(),
  isDemo: boolean("is_demo").notNull(),
  archivedAt: ts("archived_at"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const profiles = app.table("profiles", {
  id: uuid("id").primaryKey(),
  fullName: text("full_name").notNull(),
  preferredLocale: text("preferred_locale", { enum: ["en", "ar"] }).notNull(),
  phoneE164: text("phone_e164"),
  avatarPath: text("avatar_path"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const permissions = app.table("permissions", {
  key: text("key").primaryKey(),
  module: text("module").notNull(),
  descriptionEn: text("description_en").notNull(),
  descriptionAr: text("description_ar").notNull(),
  isSensitive: boolean("is_sensitive").notNull(),
});

export const roles = app.table("roles", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id"),
  key: text("key").notNull(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar").notNull(),
  isSystem: boolean("is_system").notNull(),
  isStaff: boolean("is_staff").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const rolePermissions = app.table(
  "role_permissions",
  {
    roleId: uuid("role_id").notNull(),
    permissionKey: text("permission_key").notNull(),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionKey] })],
);

export const organizationMembers = app.table("organization_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  userId: uuid("user_id").notNull(),
  roleId: uuid("role_id").notNull(),
  status: text("status", { enum: ["active", "suspended", "removed"] }).notNull(),
  invitedBy: uuid("invited_by"),
  joinedAt: ts("joined_at").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const organizationInvitations = app.table("organization_invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  email: citext("email").notNull(),
  roleId: uuid("role_id").notNull(),
  tokenHash: bytea("token_hash").notNull(),
  invitedBy: uuid("invited_by").notNull(),
  expiresAt: ts("expires_at").notNull(),
  acceptedAt: ts("accepted_at"),
  acceptedBy: uuid("accepted_by"),
  revokedAt: ts("revoked_at"),
  createdAt: ts("created_at").notNull(),
});

export const staffProfiles = app.table("staff_profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  memberId: uuid("member_id").notNull(),
  employeeCode: text("employee_code"),
  jobTitleEn: text("job_title_en"),
  jobTitleAr: text("job_title_ar"),
  employmentStatus: text("employment_status", {
    enum: ["active", "on_leave", "terminated"],
  }).notNull(),
  hireDate: date("hire_date"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const organizationSettings = app.table("organization_settings", {
  organizationId: uuid("organization_id").primaryKey(),
  bookingSlotMinutes: integer("booking_slot_minutes").notNull(),
  holdTtlSeconds: integer("hold_ttl_seconds").notNull(),
  cancellationPolicy: jsonb("cancellation_policy").notNull(),
  vatRegistered: boolean("vat_registered").notNull(),
  invoicePrefix: text("invoice_prefix").notNull(),
  receiptPrefix: text("receipt_prefix").notNull(),
  localeDefault: text("locale_default", { enum: ["en", "ar"] }).notNull(),
  branding: jsonb("branding").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const auditLogs = app.table("audit_logs", {
  id: bigint("id", { mode: "bigint" }).primaryKey(),
  organizationId: uuid("organization_id"),
  occurredAt: ts("occurred_at").notNull(),
  actorUserId: uuid("actor_user_id"),
  actorType: text("actor_type", {
    enum: ["user", "system", "webhook", "ai", "platform_admin"],
  }).notNull(),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id"),
  before: jsonb("before"),
  after: jsonb("after"),
  requestId: text("request_id"),
  reason: text("reason"),
});
