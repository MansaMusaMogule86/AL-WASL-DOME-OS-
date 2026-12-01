import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LIVE_NAV_ITEMS, NAV_SECTIONS, visibleNav, type NavSection } from "@/components/dashboard/nav";
import { isPermission, ROLE_GRANTS, STAFF_ROLES } from "@/modules/permissions/catalogue";
import en from "@/i18n/messages/en.json";

const grants = (role: (typeof STAFF_ROLES)[number]) => new Set<string>(ROLE_GRANTS[role]);
const keys = (nav: NavSection[]) => nav.flatMap((s) => s.items.map((i) => i.key));
const liveKeys = (nav: NavSection[]) => nav.flatMap((s) => s.items.filter((i) => i.status === "live").map((i) => i.key));

describe("navigation registry (D-041)", () => {
  it("every live item points at a page that exists and a real permission", () => {
    for (const item of LIVE_NAV_ITEMS) {
      expect(isPermission(item.permission), item.key).toBe(true);
      const page = path.resolve("src/app/[locale]/(dashboard)", `.${item.path}`, "page.tsx");
      expect(existsSync(page), `${item.key} → ${page}`).toBe(true);
    }
  });

  it("planned items carry a phase and no link", () => {
    for (const s of NAV_SECTIONS)
      for (const i of s.items)
        if (i.status === "planned") {
          expect(i.phase).toMatch(/^\d{2}$/);
          expect("path" in i, i.key).toBe(false);
        }
  });

  it("keys are unique and every label exists in the catalogue", () => {
    const all = NAV_SECTIONS.flatMap((s) => s.items.map((i) => i.key));
    expect(new Set(all).size).toBe(all.length);
    for (const k of all) expect(en.nav.items, k).toHaveProperty(k);
    for (const s of NAV_SECTIONS) expect(en.nav.sections, s.key).toHaveProperty(s.key);
  });

  it("shortcuts are unique", () => {
    const sc = LIVE_NAV_ITEMS.map((i) => i.shortcut).filter(Boolean);
    expect(new Set(sc).size).toBe(sc.length);
  });

  it("owner sees every section, all live modules and the planned roadmap", () => {
    const nav = visibleNav(grants("owner"));
    expect(nav.map((s) => s.key)).toEqual(NAV_SECTIONS.map((s) => s.key));
    expect(liveKeys(nav).sort()).toEqual(LIVE_NAV_ITEMS.map((i) => i.key).sort());
  });

  const ACADEMY_LIVE = [
    "academyCamps", "academyCoaches", "academyContacts", "academyContracts", "academyDirectory", "academyOverview",
    "academyPerformance", "academyRecurring", "academySchedules", "academySettings",
  ];

  // Operations pages gated by bookings.read (modules 02, 04–07); creating/releasing is re-checked on each page and in SQL.
  // "security" needs only dashboard.access, so every signed-in staff member sees it.
  const OPERATIONS_LIVE = ["reservations", "serviceRequests", "blocks", "recurring", "bulk", "checkin", "security"];
  // Sports & events (D-050): sports.read — every staff role except none (PERMISSION_MATRIX: F or R for all staff roles).
  const SPORTS_LIVE = ["events", "games", "leagues", "parties", "teams", "ticketing", "tournaments"];
  // Customers & memberships (D-052): customers.read — not marketing (segment-level only).
  const CUSTOMERS_LIVE = ["credits", "crm", "guardians", "loyalty", "memberships", "packages"];
  // Academy billing (D-055): invoices.read — owner, manager, accountant, receptionist (payments desk), auditor.
  const BILLING_LIVE = ["academyBalances", "academyInvoices", "addons", "invoices", "payments", "reconciliation", "refunds", "revenue"];   // + finance pages gated by invoices.read (D-060)
  // Communications desk (D-056): communications.read — every staff role except marketing.
  const COMMS_LIVE = ["academyComms", "inbox", "whatsapp"];
  const MARKETING_LIVE = ["automations", "campaigns", "coupons", "promotions", "retention"];
  const AFFILIATES_LIVE = ["affiliateOverview", "affiliateDirectory", "affiliatePerformance", "partners", "commissionLedger", "commissionRules", "payouts", "referrals", "vouchers"];

  it("receptionist sees only permitted live modules and no planned items", () => {
    const nav = visibleNav(grants("receptionist"));
    expect(keys(nav).sort()).toEqual([...MARKETING_LIVE, ...ACADEMY_LIVE, ...BILLING_LIVE, ...COMMS_LIVE, ...AFFILIATES_LIVE, ...OPERATIONS_LIVE, ...SPORTS_LIVE, ...CUSTOMERS_LIVE, "calendar", "facilities", "intelligence", "notifications", "overview", "pos"].sort());
  });

  it("accountant and auditor get audit but no staff management beyond their grants", () => {
    // reporting needs audit.read; roles needs staff.read.
    expect(keys(visibleNav(grants("accountant"))).sort()).toEqual([...ACADEMY_LIVE, ...BILLING_LIVE, ...COMMS_LIVE, ...AFFILIATES_LIVE, ...OPERATIONS_LIVE, ...SPORTS_LIVE, ...CUSTOMERS_LIVE, "audit", "calendar", "expenses", "facilities", "financialReports", "intelligence", "notifications", "overview", "reporting"].sort());
    expect(keys(visibleNav(grants("auditor"))).sort()).toEqual([...MARKETING_LIVE, ...ACADEMY_LIVE, ...BILLING_LIVE, ...COMMS_LIVE, ...AFFILIATES_LIVE, ...OPERATIONS_LIVE, ...SPORTS_LIVE, ...CUSTOMERS_LIVE, "audit", "calendar", "facilities", "financialReports", "intelligence", "notifications", "overview", "reporting", "roles", "staff"].sort());
  });

  it("academy pages require academies.read", () => {
    const withoutAcademies = new Set([...grants("receptionist")].filter((p) => p !== "academies.read"));
    // Billing items are gated by invoices.read (every role holding it also holds academies.read).
    expect(keys(visibleNav(withoutAcademies)).filter((k) => k.startsWith("academy") && !BILLING_LIVE.includes(k) && !COMMS_LIVE.includes(k))).toEqual([]);
  });

  it("no non-owner staff role sees planned items", () => {
    for (const role of STAFF_ROLES.filter((r) => r !== "owner"))
      for (const s of visibleNav(grants(role))) for (const i of s.items) expect(i.status, `${role}:${i.key}`).toBe("live");
  });

  it("empty permissions → empty navigation", () => {
    expect(visibleNav(new Set())).toEqual([]);
  });
});
