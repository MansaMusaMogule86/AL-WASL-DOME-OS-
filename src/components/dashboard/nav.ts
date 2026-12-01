import type { Permission } from "@/modules/permissions/catalogue";

/**
 * Navigation registry (D-041): single source for sidebar, command palette and shortcuts.
 *
 * - `live` items link to a page that exists and is gated by a real, seeded permission.
 * - `planned` items have NO path: they show the roadmap phase and are never clickable,
 *   so a module cannot look operational before it is. Their permissions do not exist
 *   yet, so only the owner (organization.ownership) sees them, as a roadmap view.
 *
 * Hiding is cosmetic — every page authorizes again and RLS is the final gate.
 */
export type NavIcon =
  | "overview" | "intelligence" | "notifications"
  | "calendar" | "reservations" | "requests" | "facilities" | "blocks" | "recurring" | "bulk" | "checkin"
  | "games" | "tournaments" | "leagues" | "academies" | "events" | "parties" | "teams"
  | "customers" | "memberships" | "packages" | "loyalty" | "credits" | "guardians"
  | "revenue" | "invoices" | "payments" | "refunds" | "pos" | "inventory" | "addons" | "expenses" | "reconciliation" | "reports"
  | "affiliates" | "directory" | "rules" | "ledger" | "payouts" | "referrals" | "partners" | "vouchers"
  | "inbox" | "whatsapp" | "campaigns" | "promotions" | "coupons" | "automations" | "retention"
  | "staff" | "roles" | "integrations" | "settings" | "security" | "audit" | "ticketing" | "readiness";

interface BaseItem {
  /** Translation key under `nav.items`. */
  key: string;
  icon: NavIcon;
}
export interface LiveNavItem extends BaseItem {
  status: "live";
  path: string;
  permission: Permission;
  /** Second key of the "g <key>" navigation shortcut. */
  shortcut?: string;
}
export interface PlannedNavItem extends BaseItem {
  status: "planned";
  /** Roadmap phase (docs/IMPLEMENTATION_ROADMAP.md). */
  phase: string;
}
export type NavItem = LiveNavItem | PlannedNavItem;

export interface NavSection {
  /** Translation key under `nav.sections`. */
  key: string;
  items: NavItem[];
}

const PLANNED_VISIBILITY: Permission = "organization.ownership";

const live = (key: string, icon: NavIcon, path: string, permission: Permission, shortcut?: string): LiveNavItem => ({
  status: "live", key, icon, path, permission, shortcut,
});
const planned = (key: string, icon: NavIcon, phase: string): PlannedNavItem => ({ status: "planned", key, icon, phase });

export const NAV_SECTIONS: readonly NavSection[] = [
  {
    key: "command",
    items: [
      live("overview", "overview", "/app", "dashboard.access", "o"),
      live("intelligence", "intelligence", "/app/intelligence", "dashboard.access", "q"),
      live("notifications", "notifications", "/app/notifications", "dashboard.access", "n"),
    ],
  },
  {
    key: "operations",
    items: [
      live("calendar", "calendar", "/app/calendar", "bookings.read", "c"),
      live("reservations", "reservations", "/app/reservations", "bookings.read", "r"),
      // D-061: extras requested with parties, events, games and bookings (drinks, speakers, DJ, decorations…).
      live("serviceRequests", "requests", "/app/requests", "bookings.read"),
      live("facilities", "facilities", "/app/facilities", "bookings.read", "f"),
      live("blocks", "blocks", "/app/blocks", "bookings.read", "b"),
      live("recurring", "recurring", "/app/recurring", "bookings.read"),
      live("bulk", "bulk", "/app/bulk", "bookings.read"),
      live("checkin", "checkin", "/app/check-in", "bookings.read", "i"),
    ],
  },
  {
    key: "sports",
    items: [
      // D-050: live on the DEMO layout; money is recorded, never collected (Phase 04).
      live("games", "games", "/app/games", "sports.read"),
      live("tournaments", "tournaments", "/app/tournaments", "sports.read"),
      live("leagues", "leagues", "/app/leagues", "sports.read"),
      live("events", "events", "/app/events", "sports.read"),
      // Al Wasl's own ticketing (ENTERTAINER is excluded from the project).
      live("ticketing", "ticketing", "/app/ticketing", "sports.read"),
      live("parties", "parties", "/app/parties", "sports.read"),
      live("teams", "teams", "/app/teams", "sports.read"),
    ],
  },
  {
    // Academy module: batch A (D-045) + operational set (D-048) live; billing waits on finance (04),
    // communications on an authorized provider (07).
    key: "academies",
    items: [
      live("academyOverview", "academies", "/app/academies", "academies.read"),
      live("academyDirectory", "directory", "/app/academies/directory", "academies.read"),
      live("academyContacts", "customers", "/app/academies/contacts", "academies.read"),
      live("academyContracts", "invoices", "/app/academies/contracts", "academies.read"),
      live("academyRecurring", "recurring", "/app/academies/recurring", "academies.read"),
      live("academySchedules", "calendar", "/app/academies/schedules", "academies.read"),
      live("academyCoaches", "teams", "/app/academies/coaches", "academies.read"),
      live("academyCamps", "events", "/app/academies/camps", "academies.read"),
      // D-055: academy billing (invoices, manually recorded payments, credit notes, balances) — no payment provider.
      live("academyInvoices", "payments", "/app/academies/invoices", "invoices.read"),
      live("academyBalances", "reconciliation", "/app/academies/balances", "invoices.read"),
      live("academyPerformance", "reports", "/app/academies/performance", "academies.read"),
      // D-056: communications desk — prepares messages and logs them; sending stays on staff devices (no provider).
      live("academyComms", "inbox", "/app/academies/communications", "communications.read"),
      live("academySettings", "settings", "/app/academies/settings", "academies.read"),
    ],
  },
  {
    key: "customers",
    items: [
      // D-052: customers + memberships live (Phase 03 scope, owner-authorized exception).
      live("crm", "customers", "/app/customers", "customers.read"),
      live("memberships", "memberships", "/app/memberships", "customers.read"),
      live("packages", "packages", "/app/packages", "customers.read"),
      live("loyalty", "loyalty", "/app/loyalty", "customers.read"),
      live("credits", "credits", "/app/credits", "customers.read"),
      live("guardians", "guardians", "/app/guardians", "customers.read"),
    ],
  },
  {
    key: "finance",
    items: [
      live("revenue", "revenue", "/app/finance/revenue", "invoices.read"),
      live("invoices", "invoices", "/app/finance/invoices", "invoices.read"),
      live("payments", "payments", "/app/finance/payments", "invoices.read"),
      live("refunds", "refunds", "/app/finance/refunds", "invoices.read"),
      live("pos", "pos", "/app/finance/pos", "pos.sell"),
      live("inventory", "inventory", "/app/finance/inventory", "inventory.manage"),
      live("addons", "addons", "/app/finance/addons", "invoices.read"),
      live("expenses", "expenses", "/app/finance/expenses", "expenses.record"),
      live("reconciliation", "reconciliation", "/app/finance/reconciliation", "invoices.read"),
      live("financialReports", "reports", "/app/finance/reports", "finance.export"),
    ],
  },
  {
    key: "affiliates",
    items: [
      live("affiliateOverview", "affiliates", "/app/affiliates", "affiliates.read"),
      live("affiliateDirectory", "directory", "/app/affiliates/directory", "affiliates.read"),
      live("commissionRules", "rules", "/app/affiliates/rules", "affiliates.read"),
      live("commissionLedger", "ledger", "/app/affiliates/ledger", "affiliates.read"),
      live("payouts", "payouts", "/app/affiliates/payouts", "affiliates.read"),
      live("referrals", "referrals", "/app/affiliates/referrals", "affiliates.read"),
      live("affiliatePerformance", "reports", "/app/affiliates/performance", "affiliates.read"),
      live("partners", "partners", "/app/affiliates/partners", "affiliates.read"),
      live("vouchers", "vouchers", "/app/affiliates/vouchers", "affiliates.read"),
    ],
  },
  {
    key: "marketing",
    items: [
      live("inbox", "inbox", "/app/marketing/inbox", "communications.read"),
      live("whatsapp", "whatsapp", "/app/marketing/whatsapp", "communications.read"),
      live("campaigns", "campaigns", "/app/marketing/campaigns", "marketing.read"),
      live("promotions", "promotions", "/app/marketing/promotions", "marketing.read"),
      live("coupons", "coupons", "/app/marketing/coupons", "marketing.read"),
      live("automations", "automations", "/app/marketing/automations", "marketing.read"),
      live("retention", "retention", "/app/marketing/retention", "marketing.read"),
    ],
  },
  {
    key: "administration",
    items: [
      live("staff", "staff", "/app/staff", "staff.read", "s"),
      live("roles", "roles", "/app/roles", "staff.read"),
      live("integrations", "integrations", "/app/integrations", "organization.settings"),
      live("reporting", "reports", "/app/reporting", "audit.read"),
      live("settings", "settings", "/app/settings", "organization.settings"),
      live("security", "security", "/app/security", "dashboard.access"),
      live("audit", "audit", "/app/audit", "audit.read", "a"),
      live("readiness", "readiness", "/app/readiness", "organization.ownership"),
    ],
  },
];

export const LIVE_NAV_ITEMS: readonly LiveNavItem[] = NAV_SECTIONS.flatMap((s) =>
  s.items.filter((i): i is LiveNavItem => i.status === "live"),
);

/** Sections the actor may see: live items they hold the permission for; planned items for the owner only. */
export function visibleNav(permissions: ReadonlySet<string>): NavSection[] {
  const showPlanned = permissions.has(PLANNED_VISIBILITY);
  return NAV_SECTIONS.map((s) => ({
    key: s.key,
    items: s.items.filter((i) => (i.status === "live" ? permissions.has(i.permission) : showPlanned)),
  })).filter((s) => s.items.length > 0);
}
