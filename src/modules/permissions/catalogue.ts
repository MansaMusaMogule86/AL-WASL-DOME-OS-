/**
 * Phase 01 permission catalogue and system-role grants.
 * Mirrors docs/PERMISSION_MATRIX.md and supabase/migrations/*_permission_seed.sql.
 * The database is authoritative at runtime; tests/db/permission-matrix.test.ts
 * fails if the seed and this file diverge.
 */
export const PERMISSIONS = [
  "dashboard.access",
  "organization.settings",
  "organization.ownership",
  "venues.manage",
  "staff.read",
  "staff.manage",
  "roles.manage",
  "audit.read",
  // Phase 02
  "facilities.manage",
  "pricing.manage",
  "bookings.read",
  "bookings.create",
  "bookings.modify",
  "bookings.cancel",
  "bookings.recurring",
  "bookings.override",
  "operations.blocks",
  // Phase 03 batch A (D-045)
  "academies.read",
  "academies.manage",
  "academies.export",
  // Sports & events (D-050)
  "sports.read",
  "sports.manage",
  "organizer.portal", // D-051: game organizers (non-staff)
  // Customers & memberships (D-052)
  "customers.read",
  "customers.manage",
  "memberships.manage",
  // Academy billing (D-055)
  "invoices.read",
  "invoices.issue",
  // Finance (D-060)
  "refunds.issue",
  "refunds.approve",
  "pos.sell",
  "inventory.manage",
  "expenses.record",
  "cash.manage",
  "finance.export",
  "payments.collect",
  "credit_notes.issue",
  // Communications desk, loyalty, customer credits (D-056)
  "communications.read",
  "communications.manage",
  "loyalty.manage",
  "credits.use",
  "credits.issue",
  // D-058: affiliates & commissions
  "affiliates.read",
  "affiliates.manage",
  "referrals.record",
  "commissions.approve",
  "payouts.request",
  "payouts.approve",
  "partners.manage",
  "vouchers.redeem",
  // D-059: marketing & communications
  "marketing.read",
  "marketing.manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const STAFF_ROLES = [
  "owner",
  "manager",
  "accountant",
  "receptionist",
  "operations",
  "marketing",
  "auditor",
] as const;

export const NON_STAFF_ROLES = ["academy_rep", "organizer", "affiliate", "partner_user", "customer"] as const;

export type SystemRole = (typeof STAFF_ROLES)[number] | (typeof NON_STAFF_ROLES)[number];

export const ROLE_GRANTS: Record<SystemRole, readonly Permission[]> = {
  owner: [
    "dashboard.access",
    "organization.settings",
    "organization.ownership",
    "venues.manage",
    "staff.read",
    "staff.manage",
    "roles.manage",
    "audit.read",
    "facilities.manage",
    "pricing.manage",
    "bookings.read",
    "bookings.create",
    "bookings.modify",
    "bookings.cancel",
    "bookings.recurring",
    "bookings.override",
    "operations.blocks",
    "academies.read",
    "academies.manage",
    "academies.export",
    "sports.read",
    "sports.manage",
    "customers.read",
    "customers.manage",
    "memberships.manage",
    "invoices.read", "invoices.issue", "payments.collect", "credit_notes.issue", "refunds.issue", "refunds.approve", "pos.sell", "inventory.manage", "expenses.record", "cash.manage", "finance.export",
    "communications.read", "communications.manage", "loyalty.manage", "credits.use", "credits.issue",
    "affiliates.read", "affiliates.manage", "referrals.record", "commissions.approve", "payouts.request", "payouts.approve", "partners.manage", "vouchers.redeem", "marketing.read", "marketing.manage",
  ],
  manager: [
    "dashboard.access",
    "venues.manage",
    "staff.read",
    "staff.manage",
    "audit.read",
    "facilities.manage",
    "pricing.manage",
    "bookings.read",
    "bookings.create",
    "bookings.modify",
    "bookings.cancel",
    "bookings.recurring",
    "bookings.override",
    "operations.blocks",
    "academies.read",
    "academies.manage",
    "sports.read",
    "sports.manage",
    "customers.read",
    "customers.manage",
    "memberships.manage",
    "invoices.read", "invoices.issue", "payments.collect", "credit_notes.issue", "refunds.issue", "refunds.approve", "pos.sell", "inventory.manage", "expenses.record", "cash.manage", "finance.export",
    "communications.read", "communications.manage", "loyalty.manage", "credits.use", "credits.issue",
    "affiliates.read", "affiliates.manage", "referrals.record", "commissions.approve", "payouts.request", "payouts.approve", "partners.manage", "vouchers.redeem", "marketing.read", "marketing.manage",
  ],
  accountant: ["dashboard.access", "audit.read", "bookings.read", "academies.read", "sports.read", "customers.read", "invoices.read", "invoices.issue", "payments.collect", "credit_notes.issue",
    "refunds.issue", "refunds.approve", "inventory.manage", "expenses.record", "cash.manage", "finance.export", "communications.read", "credits.use", "credits.issue", "affiliates.read", "commissions.approve", "payouts.request", "payouts.approve"],
  receptionist: [
    "dashboard.access", "bookings.read", "bookings.create", "bookings.modify", "bookings.cancel", "academies.read",
    "sports.read", "sports.manage", "customers.read", "customers.manage", "memberships.manage",
    "invoices.read", "payments.collect", "refunds.issue", "pos.sell", "cash.manage", "communications.read", "communications.manage", "loyalty.manage", "credits.use",
    "affiliates.read", "referrals.record", "vouchers.redeem", "marketing.read",
  ],
  operations: ["dashboard.access", "facilities.manage", "bookings.read", "operations.blocks", "academies.read", "sports.read", "sports.manage", "customers.read", "communications.read", "inventory.manage"],
  marketing: ["dashboard.access", "bookings.read", "academies.read", "sports.read", "affiliates.read", "affiliates.manage", "referrals.record", "partners.manage", "marketing.read", "marketing.manage"],
  auditor: ["dashboard.access", "staff.read", "audit.read", "bookings.read", "academies.read", "sports.read", "customers.read", "invoices.read", "communications.read", "affiliates.read", "marketing.read", "finance.export"],
  academy_rep: [],
  organizer: ["organizer.portal"],
  affiliate: [],
  partner_user: [],
  customer: [],
};

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}
