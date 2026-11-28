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
  ],
  manager: ["dashboard.access", "venues.manage", "staff.read", "staff.manage", "audit.read"],
  accountant: ["dashboard.access", "audit.read"],
  receptionist: ["dashboard.access"],
  operations: ["dashboard.access"],
  marketing: ["dashboard.access"],
  auditor: ["dashboard.access", "staff.read", "audit.read"],
  academy_rep: [],
  organizer: [],
  affiliate: [],
  partner_user: [],
  customer: [],
};

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}
