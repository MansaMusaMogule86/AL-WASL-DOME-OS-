import type { Permission } from "@/modules/permissions/catalogue";
import { TOUR_TARGETS, type TourStepDefinition, type TutorialDefinition } from "./types";

/**
 * Centralized, typed tutorial registry for Al Wasl Guide.
 * - Live modules target only real, implemented, permission-checked components via `data-tour`.
 * - Pending roadmap modules are explicitly marked `availability: "pending"` with their phase gate
 *   so unavailable functionality is never presented as operational.
 * - ENTERTAINER is permanently excluded; ticketing refers exclusively to Al Wasl's native ticketing.
 */
export const TUTORIAL_REGISTRY: readonly TutorialDefinition[] = [
  {
    id: "owner-quick-intro",
    version: "1.0",
    category: "getting_started",
    titleKey: "modules.ownerQuickIntro.title",
    descriptionKey: "modules.ownerQuickIntro.description",
    availability: "live",
    modes: ["automatic", "interactive", "presentation"],
    eligibleRoles: [],
    requiredPermissions: ["dashboard.access"],
    estimatedMinutes: 2,
    steps: [
      {
        id: "welcome",
        route: "/app",
        titleKey: "steps.welcome.title",
        bodyKey: "steps.welcome.body",
        placement: "over",
        safeAction: "scroll-top",
      },
      {
        id: "sidebar-nav",
        targetId: TOUR_TARGETS.sidebarNav,
        route: "/app",
        titleKey: "steps.sidebarNav.title",
        bodyKey: "steps.sidebarNav.body",
        placement: "right",
        optional: true,
      },
      {
        id: "dashboard-hero",
        targetId: TOUR_TARGETS.dashboardHero,
        route: "/app",
        titleKey: "steps.dashboardHero.title",
        bodyKey: "steps.dashboardHero.body",
        placement: "bottom",
      },
      {
        id: "date-range",
        targetId: TOUR_TARGETS.dateRangeControls,
        route: "/app",
        titleKey: "steps.dateRange.title",
        bodyKey: "steps.dateRange.body",
        placement: "bottom",
      },
      {
        id: "kpi-grid",
        targetId: TOUR_TARGETS.kpiGrid,
        route: "/app",
        titleKey: "steps.kpiGrid.title",
        bodyKey: "steps.kpiGrid.body",
        placement: "bottom",
      },
      {
        id: "booking-calendar",
        targetId: TOUR_TARGETS.bookingCalendar,
        route: "/app",
        titleKey: "steps.bookingCalendar.title",
        bodyKey: "steps.bookingCalendar.body",
        placement: "right",
        requiredPermission: "bookings.read",
      },
      {
        id: "pitch-status",
        targetId: TOUR_TARGETS.pitchStatus,
        route: "/app",
        titleKey: "steps.pitchStatus.title",
        bodyKey: "steps.pitchStatus.body",
        placement: "left",
        requiredPermission: "bookings.read",
      },
      {
        id: "revenue-trend",
        targetId: TOUR_TARGETS.revenueTrend,
        route: "/app",
        titleKey: "steps.revenueTrend.title",
        bodyKey: "steps.revenueTrend.body",
        placement: "left",
        requiredPermission: "bookings.read",
      },
      {
        id: "intelligence-trigger",
        targetId: TOUR_TARGETS.headerIntelligence,
        route: "/app",
        titleKey: "steps.intelligenceTrigger.title",
        bodyKey: "steps.intelligenceTrigger.body",
        placement: "bottom",
      },
      {
        id: "complete",
        route: "/app",
        titleKey: "steps.complete.title",
        bodyKey: "steps.complete.body",
        placement: "over",
      },
    ],
  },
  {
    id: "executive-full-walkthrough",
    version: "1.0",
    category: "dashboard",
    titleKey: "modules.executiveFull.title",
    descriptionKey: "modules.executiveFull.description",
    availability: "live",
    modes: ["automatic", "presentation"],
    eligibleRoles: ["owner", "manager"],
    requiredPermissions: ["dashboard.access", "bookings.read"],
    estimatedMinutes: 4,
    steps: [
      {
        id: "exec-welcome",
        route: "/app",
        titleKey: "steps.welcome.title",
        bodyKey: "steps.welcome.body",
        placement: "over",
      },
      {
        id: "exec-kpi-booked",
        targetId: TOUR_TARGETS.kpiBookedValue,
        route: "/app",
        titleKey: "steps.kpiBookedValue.title",
        bodyKey: "steps.kpiBookedValue.body",
        placement: "bottom",
      },
      {
        id: "exec-kpi-occupancy",
        targetId: TOUR_TARGETS.kpiOccupancy,
        route: "/app",
        titleKey: "steps.kpiOccupancy.title",
        bodyKey: "steps.kpiOccupancy.body",
        placement: "bottom",
      },
      {
        id: "exec-calendar",
        targetId: TOUR_TARGETS.bookingCalendar,
        route: "/app",
        titleKey: "steps.bookingCalendar.title",
        bodyKey: "steps.bookingCalendar.body",
        placement: "right",
      },
      {
        id: "exec-pitches",
        targetId: TOUR_TARGETS.pitchStatus,
        route: "/app",
        titleKey: "steps.pitchStatus.title",
        bodyKey: "steps.pitchStatus.body",
        placement: "left",
      },
      {
        id: "exec-secondary",
        targetId: TOUR_TARGETS.secondaryFacilities,
        route: "/app",
        titleKey: "steps.secondaryFacilities.title",
        bodyKey: "steps.secondaryFacilities.body",
        placement: "left",
      },
      {
        id: "exec-trend",
        targetId: TOUR_TARGETS.revenueTrend,
        route: "/app",
        titleKey: "steps.revenueTrend.title",
        bodyKey: "steps.revenueTrend.body",
        placement: "left",
      },
      {
        id: "exec-academies",
        targetId: TOUR_TARGETS.academyDirectory,
        route: "/app/academies/directory",
        titleKey: "steps.academyDirectory.title",
        bodyKey: "steps.academyDirectory.body",
        placement: "bottom",
        requiredPermission: "academies.read",
      },
      {
        id: "exec-staff",
        targetId: TOUR_TARGETS.staffDirectory,
        route: "/app/staff",
        titleKey: "steps.staffDirectory.title",
        bodyKey: "steps.staffDirectory.body",
        placement: "bottom",
        requiredPermission: "staff.read",
      },
      {
        id: "exec-complete",
        route: "/app",
        titleKey: "steps.complete.title",
        bodyKey: "steps.complete.body",
        placement: "over",
      },
    ],
  },
  {
    id: "reception-booking-training",
    version: "1.0",
    category: "bookings",
    titleKey: "modules.receptionBooking.title",
    descriptionKey: "modules.receptionBooking.description",
    availability: "live",
    modes: ["interactive", "practice", "automatic"],
    eligibleRoles: ["owner", "manager", "receptionist", "operations"],
    requiredPermissions: ["dashboard.access", "bookings.read"],
    estimatedMinutes: 3,
    steps: [
      {
        id: "rec-calendar",
        targetId: TOUR_TARGETS.bookingCalendar,
        route: "/app",
        titleKey: "steps.bookingCalendar.title",
        bodyKey: "steps.bookingCalendar.body",
        placement: "right",
      },
      {
        id: "rec-facility-filter",
        targetId: TOUR_TARGETS.calendarFacilityFilter,
        route: "/app",
        titleKey: "steps.facilityFilter.title",
        bodyKey: "steps.facilityFilter.body",
        placement: "bottom",
        interaction: { type: "change", targetId: TOUR_TARGETS.calendarFacilityFilter },
      },
      {
        id: "rec-slots",
        targetId: TOUR_TARGETS.calendarGrid,
        route: "/app",
        titleKey: "steps.availableSlots.title",
        bodyKey: "steps.availableSlots.body",
        placement: "top",
      },
      {
        id: "rec-full-dome-conflict",
        targetId: TOUR_TARGETS.secondaryFacilities,
        route: "/app",
        titleKey: "steps.fullDomeConflict.title",
        bodyKey: "steps.fullDomeConflict.body",
        placement: "left",
      },
      {
        id: "rec-safety-complete",
        route: "/app",
        titleKey: "steps.practiceSafety.title",
        bodyKey: "steps.practiceSafety.body",
        placement: "over",
      },
    ],
  },
  {
    id: "facilities-status-guide",
    version: "1.0",
    category: "facilities",
    titleKey: "modules.facilitiesStatus.title",
    descriptionKey: "modules.facilitiesStatus.description",
    availability: "live",
    modes: ["automatic", "interactive"],
    eligibleRoles: [],
    requiredPermissions: ["bookings.read"],
    estimatedMinutes: 2,
    steps: [
      {
        id: "fac-pitch-1",
        targetId: TOUR_TARGETS.pitchCard1,
        route: "/app",
        titleKey: "steps.pitch1.title",
        bodyKey: "steps.pitch1.body",
        placement: "left",
        optional: true,
      },
      {
        id: "fac-secondary",
        targetId: TOUR_TARGETS.secondaryFacilities,
        route: "/app",
        titleKey: "steps.secondaryFacilities.title",
        bodyKey: "steps.secondaryFacilities.body",
        placement: "left",
      },
      {
        id: "fac-grid",
        targetId: TOUR_TARGETS.facilitiesGrid,
        route: "/app/facilities",
        titleKey: "steps.facilitiesGrid.title",
        bodyKey: "steps.facilitiesGrid.body",
        placement: "bottom",
      },
    ],
  },
  {
    id: "academy-directory-training",
    version: "1.0",
    category: "academies",
    titleKey: "modules.academyDirectory.title",
    descriptionKey: "modules.academyDirectory.description",
    availability: "live",
    modes: ["interactive", "automatic"],
    eligibleRoles: [],
    requiredPermissions: ["academies.read"],
    estimatedMinutes: 3,
    steps: [
      {
        id: "acad-header",
        targetId: TOUR_TARGETS.academyDirectory,
        route: "/app/academies/directory",
        titleKey: "steps.academyDirectory.title",
        bodyKey: "steps.academyDirectory.body",
        placement: "bottom",
      },
      {
        id: "acad-filters",
        targetId: TOUR_TARGETS.academyFilters,
        route: "/app/academies/directory",
        titleKey: "steps.academyFilters.title",
        bodyKey: "steps.academyFilters.body",
        placement: "bottom",
        optional: true,
      },
      {
        id: "acad-table",
        targetId: TOUR_TARGETS.academyTable,
        route: "/app/academies/directory",
        titleKey: "steps.academyVerification.title",
        bodyKey: "steps.academyVerification.body",
        placement: "top",
      },
    ],
  },
  {
    id: "intelligence-assistant-guide",
    version: "1.0",
    category: "intelligence",
    titleKey: "modules.intelligenceGuide.title",
    descriptionKey: "modules.intelligenceGuide.description",
    availability: "live",
    modes: ["interactive", "automatic"],
    eligibleRoles: [],
    requiredPermissions: ["dashboard.access"],
    estimatedMinutes: 2,
    steps: [
      {
        id: "ai-header-btn",
        targetId: TOUR_TARGETS.headerIntelligence,
        route: "/app",
        titleKey: "steps.intelligenceTrigger.title",
        bodyKey: "steps.intelligenceTrigger.body",
        placement: "bottom",
        safeAction: "open-intelligence",
      },
      {
        id: "ai-panel",
        targetId: TOUR_TARGETS.intelligencePanel,
        route: "/app",
        titleKey: "steps.intelligencePanel.title",
        bodyKey: "steps.intelligencePanel.body",
        placement: "left",
        optional: true,
      },
    ],
  },
  {
    id: "staff-admin-guide",
    version: "1.0",
    category: "administration",
    titleKey: "modules.staffAdmin.title",
    descriptionKey: "modules.staffAdmin.description",
    availability: "live",
    modes: ["automatic"],
    eligibleRoles: ["owner", "manager", "auditor"],
    requiredPermissions: ["staff.read"],
    estimatedMinutes: 2,
    steps: [
      {
        id: "adm-staff",
        targetId: TOUR_TARGETS.staffDirectory,
        route: "/app/staff",
        titleKey: "steps.staffDirectory.title",
        bodyKey: "steps.staffDirectory.body",
        placement: "bottom",
      },
      {
        id: "adm-audit",
        targetId: TOUR_TARGETS.auditLog,
        route: "/app/audit",
        titleKey: "steps.auditLog.title",
        bodyKey: "steps.auditLog.body",
        placement: "bottom",
        requiredPermission: "audit.read",
      },
    ],
  },

  // --- Sports & events (D-050) ---
  {
    id: "sports-events-guide",
    version: "1.0",
    category: "games",
    titleKey: "modules.sportsEvents.title",
    descriptionKey: "modules.sportsEvents.description",
    availability: "live",
    modes: ["automatic", "interactive"],
    eligibleRoles: ["owner", "manager", "receptionist", "operations"],
    requiredPermissions: ["sports.read"],
    estimatedMinutes: 4,
    steps: [
      { id: "sp-games", targetId: TOUR_TARGETS.sportsGames, route: "/app/games", titleKey: "steps.sportsGames.title", bodyKey: "steps.sportsGames.body", placement: "top", requiredPermission: "sports.read" },
      { id: "sp-teams", targetId: TOUR_TARGETS.sportsTeams, route: "/app/teams", titleKey: "steps.sportsTeams.title", bodyKey: "steps.sportsTeams.body", placement: "top", requiredPermission: "sports.read" },
      { id: "sp-leagues", targetId: TOUR_TARGETS.sportsLeagues, route: "/app/leagues", titleKey: "steps.sportsLeagues.title", bodyKey: "steps.sportsLeagues.body", placement: "top", requiredPermission: "sports.read" },
      { id: "sp-tournaments", targetId: TOUR_TARGETS.sportsTournaments, route: "/app/tournaments", titleKey: "steps.sportsTournaments.title", bodyKey: "steps.sportsTournaments.body", placement: "top", requiredPermission: "sports.read" },
      { id: "sp-events", targetId: TOUR_TARGETS.sportsEvents, route: "/app/events", titleKey: "steps.sportsEvents.title", bodyKey: "steps.sportsEvents.body", placement: "top", requiredPermission: "sports.read" },
      { id: "sp-parties", targetId: TOUR_TARGETS.sportsParties, route: "/app/parties", titleKey: "steps.sportsParties.title", bodyKey: "steps.sportsParties.body", placement: "top", requiredPermission: "sports.read" },
    ],
  },
  {
    id: "ticketing-door-guide",
    version: "1.0",
    category: "ticketing",
    titleKey: "modules.ticketingDoor.title",
    descriptionKey: "modules.ticketingDoor.description",
    availability: "live",
    modes: ["automatic", "interactive"],
    eligibleRoles: ["owner", "manager", "receptionist", "operations"],
    requiredPermissions: ["sports.read"],
    estimatedMinutes: 2,
    steps: [
      { id: "tk-desk", targetId: TOUR_TARGETS.sportsTicketing, route: "/app/ticketing", titleKey: "steps.sportsTicketing.title", bodyKey: "steps.sportsTicketing.body", placement: "top", requiredPermission: "sports.read" },
    ],
  },

  {
    id: "customers-memberships-guide",
    version: "1.0",
    category: "customers",
    titleKey: "modules.customersMemberships.title",
    descriptionKey: "modules.customersMemberships.description",
    availability: "live",
    modes: ["automatic", "interactive"],
    eligibleRoles: ["owner", "manager", "receptionist"],
    requiredPermissions: ["customers.read"],
    estimatedMinutes: 2,
    steps: [
      { id: "cm-list", targetId: TOUR_TARGETS.customersList, route: "/app/customers", titleKey: "steps.customersList.title", bodyKey: "steps.customersList.body", placement: "top", requiredPermission: "customers.read" },
      { id: "cm-desk", targetId: TOUR_TARGETS.membershipsDesk, route: "/app/memberships", titleKey: "steps.membershipsDesk.title", bodyKey: "steps.membershipsDesk.body", placement: "top", requiredPermission: "customers.read" },
    ],
  },

  // --- Pending Roadmap Modules (honestly gated — never faked) ---
  {
    id: "finance-ledger-pending",
    version: "1.0",
    category: "finance",
    titleKey: "modules.financePending.title",
    descriptionKey: "modules.financePending.description",
    availability: "pending",
    pendingPhase: "Phase 04",
    modes: ["interactive"],
    eligibleRoles: ["owner", "manager", "accountant"],
    requiredPermissions: ["dashboard.access"],
    estimatedMinutes: 4,
    steps: [],
  },
  {
    id: "affiliates-commissions-pending",
    version: "1.0",
    category: "affiliates",
    titleKey: "modules.affiliatesPending.title",
    descriptionKey: "modules.affiliatesPending.description",
    availability: "pending",
    pendingPhase: "Phase 08",
    modes: ["interactive"],
    eligibleRoles: ["owner", "manager"],
    requiredPermissions: ["dashboard.access"],
    estimatedMinutes: 4,
    steps: [],
  },
  {
    id: "marketing-comms-pending",
    version: "1.0",
    category: "marketing",
    titleKey: "modules.marketingPending.title",
    descriptionKey: "modules.marketingPending.description",
    availability: "pending",
    pendingPhase: "Phase 07",
    modes: ["interactive"],
    eligibleRoles: ["owner", "manager", "marketing"],
    requiredPermissions: ["dashboard.access"],
    estimatedMinutes: 3,
    steps: [],
  },
];

export function getTutorialById(id: string): TutorialDefinition | undefined {
  return TUTORIAL_REGISTRY.find((t) => t.id === id);
}

export function canStartTutorial(tutorial: TutorialDefinition, permissions: ReadonlySet<string>): boolean {
  if (tutorial.availability !== "live") return false;
  return tutorial.requiredPermissions.every((p: Permission) => permissions.has(p));
}

export function filterAuthorizedSteps(
  tutorial: TutorialDefinition,
  permissions: ReadonlySet<string>,
): TourStepDefinition[] {
  return tutorial.steps.filter((s) => !s.requiredPermission || permissions.has(s.requiredPermission));
}

export function getPrimaryOnboardingTutorial(permissions: ReadonlySet<string>): TutorialDefinition {
  const ownerIntro = getTutorialById("owner-quick-intro")!;
  if (canStartTutorial(ownerIntro, permissions)) return ownerIntro;
  return TUTORIAL_REGISTRY.find((t) => canStartTutorial(t, permissions)) ?? ownerIntro;
}

export function getPageTutorial(
  pathname: string,
  locale: "en" | "ar",
  permissions: ReadonlySet<string>,
): TutorialDefinition | null {
  const rel = pathname.startsWith(`/${locale}`) ? pathname.slice(locale.length + 1) : pathname;
  let candidateId = "owner-quick-intro";
  if (rel.startsWith("/app/academies")) candidateId = "academy-directory-training";
  else if (rel.startsWith("/app/facilities")) candidateId = "facilities-status-guide";
  else if (rel.startsWith("/app/staff") || rel.startsWith("/app/audit")) candidateId = "staff-admin-guide";
  const found = getTutorialById(candidateId);
  if (found && canStartTutorial(found, permissions)) return found;
  const fallback = getPrimaryOnboardingTutorial(permissions);
  return canStartTutorial(fallback, permissions) ? fallback : null;
}
