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
  ],
  accountant: ["dashboard.access", "audit.read", "bookings.read", "academies.read", "sports.read", "customers.read"],
  receptionist: [
    "dashboard.access", "bookings.read", "bookings.create", "bookings.modify", "bookings.cancel", "academies.read",
    "sports.read", "sports.manage", "customers.read", "customers.manage", "memberships.manage",
  ],
  operations: ["dashboard.access", "facilities.manage", "bookings.read", "operations.blocks", "academies.read", "sports.read", "sports.manage", "customers.read"],
  marketing: ["dashboard.access", "bookings.read", "academies.read", "sports.read"],
  auditor: ["dashboard.access", "staff.read", "audit.read", "bookings.read", "academies.read", "sports.read", "customers.read"],
  academy_rep: [],
  organizer: ["organizer.portal"],
  affiliate: [],
  partner_user: [],
  customer: [],
};

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}
