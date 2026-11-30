import type { Permission, STAFF_ROLES } from "@/modules/permissions/catalogue";

export type StaffRole = (typeof STAFF_ROLES)[number];

export type GuideMode = "automatic" | "interactive" | "practice" | "presentation";

export type GuideStatus = "not_started" | "in_progress" | "completed" | "skipped" | "dismissed";

export type GuideCategory =
  | "getting_started"
  | "dashboard"
  | "bookings"
  | "facilities"
  | "customers"
  | "academies"
  | "finance"
  | "affiliates"
  | "ticketing"
  | "games"
  | "marketing"
  | "intelligence"
  | "administration";

export type GuidePlacement = "top" | "bottom" | "left" | "right" | "over";

/**
 * Explicit allowlist of safe, non-mutating UI actions a tutorial step may invoke.
 * Arbitrary JavaScript, SQL, or mutating API calls are strictly forbidden.
 */
export type SafeTourAction =
  | "none"
  | "open-intelligence"
  | "close-intelligence"
  | "scroll-top";

export type StepInteraction =
  | { type: "observe" }
  | { type: "click"; targetId: TourTargetId }
  | { type: "change"; targetId: TourTargetId };

/**
 * Centralized registry of stable semantic data-tour identifiers.
 * Never target generated Tailwind classes, fragile DOM positions, or translated text.
 */
export const TOUR_TARGETS = {
  sidebarNav: "sidebar-nav",
  headerSearch: "header-search",
  headerIntelligence: "intelligence-button",
  headerGuide: "guide-button",
  themeSwitcher: "theme-switcher",
  dashboardOverview: "dashboard-overview",
  dashboardHero: "dashboard-hero",
  dateRangeControls: "date-range-controls",
  kpiGrid: "kpi-grid",
  kpiBookedValue: "kpi-booked-value",
  kpiTotalBookings: "kpi-total-bookings",
  kpiActiveCustomers: "kpi-active-customers",
  kpiOccupancy: "kpi-occupancy",
  bookingCalendar: "booking-calendar",
  calendarFacilityFilter: "calendar-facility-filter",
  calendarGrid: "calendar-grid",
  pitchStatus: "pitch-status",
  pitchCard1: "pitch-card-1",
  pitchCard2: "pitch-card-2",
  pitchCard3: "pitch-card-3",
  secondaryFacilities: "secondary-facilities",
  revenueTrend: "revenue-trend",
  upcomingGames: "upcoming-games",
  affiliateProgram: "affiliate-program",
  intelligencePanel: "intelligence-panel",
  academyDirectory: "academy-directory",
  academyFilters: "academy-filters",
  academyTable: "academy-table",
  facilitiesGrid: "facilities-grid",
  staffDirectory: "staff-directory",
  auditLog: "audit-log",
  sportsGames: "sports-games",
  sportsTeams: "sports-teams",
  sportsLeagues: "sports-leagues",
  sportsTournaments: "sports-tournaments",
  sportsEvents: "sports-events",
  sportsTicketing: "sports-ticketing",
  sportsParties: "sports-parties",
  customersList: "customers-list",
  membershipsDesk: "memberships-desk",
} as const;

export type TourTargetId = (typeof TOUR_TARGETS)[keyof typeof TOUR_TARGETS];

export interface TourStepDefinition {
  id: string;
  /** Optional target; omit for centered welcome/summary steps. */
  targetId?: TourTargetId;
  /** Route relative to `/${locale}` (e.g. "/app", "/app/academies/directory"). */
  route: string;
  titleKey: string;
  bodyKey: string;
  placement?: GuidePlacement;
  interaction?: StepInteraction;
  optional?: boolean;
  safeAction?: SafeTourAction;
  /** Per-step auto-advance override in seconds (defaults to user preference). */
  autoAdvanceSeconds?: number;
  /** Optional permission required for this specific step; filtered out if actor lacks it. */
  requiredPermission?: Permission;
}

export interface TutorialDefinition {
  id: string;
  version: string;
  category: GuideCategory;
  titleKey: string;
  descriptionKey: string;
  /** Whether the underlying CRM module is live today or awaiting a future roadmap phase. */
  availability: "live" | "pending";
  /** Roadmap phase label when availability === "pending" (e.g. "Phase 04"). */
  pendingPhase?: string;
  /** Supported modes for this tutorial. */
  modes: readonly GuideMode[];
  /** Roles eligible for this tutorial (empty = all staff roles). */
  eligibleRoles: readonly StaffRole[];
  /** Permissions required to start this tutorial. */
  requiredPermissions: readonly Permission[];
  estimatedMinutes: number;
  steps: readonly TourStepDefinition[];
}

export interface TutorialProgressRecord {
  tutorialId: string;
  tutorialVersion: string;
  status: GuideStatus;
  currentStepIndex: number;
  completedStepIds: string[];
  skippedStepIds: string[];
  startedAt: string | null;
  lastActivityAt: string;
  completedAt: string | null;
  durationSeconds: number | null;
}

export interface TutorialPreferences {
  dismissedWelcomeVersion: string | null;
  narrationEnabled: boolean;
  narrationRate: number;
  narrationVoice: string | null;
  autoAdvanceSeconds: number;
}

export interface GuideStatePayload {
  progress: TutorialProgressRecord[];
  preferences: TutorialPreferences;
}

export interface TeamTrainingAnalytics {
  totalStaff: number;
  startedOnboarding: number;
  completedOnboarding: number;
  completionRatePct: number;
  averageDurationSeconds: number | null;
  frequentlySkippedSteps: { stepId: string; count: number }[];
  byRole: { roleKey: string; staffCount: number; completedCount: number }[];
  moduleCompletions: { tutorialId: string; started: number; completed: number }[];
}

export const GUIDE_WELCOME_VERSION = "1.0";
