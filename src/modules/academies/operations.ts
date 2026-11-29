/**
 * Academy operational set (D-048, migration 1200) — pure, client-safe definitions:
 * statuses, input schemas, engine error mapping and derived states. Unit-tested.
 * No money is posted anywhere in this module: rates are recorded contract terms only.
 */
import { z } from "zod";
import { CONTACT_ROLES } from "./constants";

export const CONTRACT_STATUSES = ["draft", "pending_approval", "active", "suspended", "ended", "terminated"] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];
export const BILLING_BASES = ["per_session", "monthly_fixed", "seasonal_fixed", "revenue_share"] as const;
export const CAMP_STATUSES = ["draft", "scheduled", "cancelled", "historical"] as const;
/** Contact roles shown on the coaches & representatives page (external people, never CRM users). */
export const PEOPLE_ROLES = ["coach", "representative", "manager", "owner"] as const satisfies readonly (typeof CONTACT_ROLES)[number][];

/** Allowed contract transitions → the action key used for buttons and translations (mirrors app.transition_academy_contract). */
export const CONTRACT_TRANSITIONS: Record<ContractStatus, { to: ContractStatus; action: string; needsReason: boolean; approval?: true }[]> = {
  draft: [
    { to: "pending_approval", action: "submit", needsReason: false },
    { to: "terminated", action: "discard", needsReason: true },
  ],
  pending_approval: [
    { to: "active", action: "approve", needsReason: false, approval: true },
    { to: "draft", action: "return", needsReason: false },
    { to: "terminated", action: "reject", needsReason: true },
  ],
  active: [
    { to: "suspended", action: "suspend", needsReason: true },
    { to: "ended", action: "end", needsReason: true },
    { to: "terminated", action: "terminate", needsReason: true },
  ],
  suspended: [
    { to: "active", action: "resume", needsReason: true },
    { to: "ended", action: "end", needsReason: true },
    { to: "terminated", action: "terminate", needsReason: true },
  ],
  ended: [],
  terminated: [],
};

const businessDate = z.iso.date();
const optionalText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(max).optional());
const optionalMoney = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  // Entered as AED with up to 2 decimals; stored as fils (bigint minor units). Never a float in storage.
  z.string().trim().regex(/^\d{1,9}(\.\d{1,2})?$/, "money").optional(),
);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "time");
const weekday = z.coerce.number().int().min(1).max(7);

export const contractInput = z
  .object({
    academyId: z.uuid(),
    title: z.string().trim().min(2).max(160),
    startsOn: businessDate,
    endsOn: businessDate,
    billingBasis: z.enum(BILLING_BASES),
    rate: optionalMoney,
    deposit: optionalMoney,
    holidayDates: z.preprocess(
      (v) => (typeof v === "string" ? v.split(/[\s,]+/).filter(Boolean) : v),
      z.array(businessDate).max(60),
    ),
    termsNotes: optionalText(4000),
  })
  .refine((c) => c.endsOn >= c.startsOn, { path: ["endsOn"], message: "endBeforeStart" })
  .refine((c) => daysBetween(c.startsOn, c.endsOn) <= 730, { path: ["endsOn"], message: "tooLong" });

export const slotInput = z.object({
  resourceId: z.uuid(),
  weekday,
  startTime: time,
  durationMinutes: z.coerce.number().int().min(30).max(600).refine((m) => m % 30 === 0, "slotMultiple"),
});

export const allocationInput = z
  .object({ from: businessDate, to: businessDate, skipConflicts: z.preprocess((v) => v === "on" || v === true, z.boolean()) })
  .refine((a) => a.to >= a.from, { path: ["to"], message: "endBeforeStart" })
  .refine((a) => daysBetween(a.from, a.to) <= 182, { path: ["to"], message: "tooLong" });

export const campInput = z
  .object({
    academyId: z.uuid(),
    name: z.string().trim().min(2).max(160),
    startsOn: businessDate,
    endsOn: businessDate,
    weekdays: z.array(weekday).min(1).max(7),
    startTime: time,
    durationMinutes: z.coerce.number().int().min(30).max(600).refine((m) => m % 30 === 0, "slotMultiple"),
    resourceId: z.uuid(),
    capacity: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(1).max(1000).optional()),
    ageMin: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(2).max(99).optional()),
    ageMax: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(2).max(99).optional()),
    notes: optionalText(2000),
  })
  .refine((c) => c.endsOn >= c.startsOn, { path: ["endsOn"], message: "endBeforeStart" })
  .refine((c) => daysBetween(c.startsOn, c.endsOn) <= 182, { path: ["endsOn"], message: "tooLong" })
  .refine((c) => c.ageMin == null || c.ageMax == null || c.ageMin <= c.ageMax, { path: ["ageMax"], message: "ageRange" });

export const settingsInput = z.object({
  renewalReminderDays: z.coerce.number().int().min(7).max(180),
  defaultSessionMinutes: z.coerce.number().int().min(30).max(240).refine((m) => m % 30 === 0, "slotMultiple"),
  defaultResourceId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()),
  managersCanApprove: z.preprocess((v) => v === "on" || v === true, z.boolean()),
  showAdvertisedSchedules: z.preprocess((v) => v === "on" || v === true, z.boolean()),
});

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** "12.50" AED → 1250n fils. Exact string arithmetic (rule 6: no floats). */
export function toMinor(major: string): bigint {
  const [int, frac = ""] = major.split(".");
  return BigInt(int!) * 100n + BigInt((frac + "00").slice(0, 2));
}

/** Display state: an active contract whose end date passed is shown as expired; renewal is due within the reminder window. */
export function contractDisplay(c: { status: ContractStatus; endsOn: string }, today: string, reminderDays: number) {
  const expired = (c.status === "active" || c.status === "suspended") && c.endsOn < today;
  const daysLeft = daysBetween(today, c.endsOn);
  const renewalDue = c.status === "active" && !expired && daysLeft <= reminderDays;
  return { label: expired ? ("expired" as const) : c.status, renewalDue, daysLeft };
}

/** Engine SQLSTATE → translation key under `academyOps.errors` (never raw database text). */
const ERRORS: Record<string, string> = {
  "42501": "forbidden",
  "23505": "duplicate",
  "23514": "validation",
  "22P02": "validation",
  "22007": "validation",
  "22008": "validation",
  "23503": "validation",
  "23P01": "slotUnavailable",
  AW010: "misaligned",
  AW011: "outsideHours",
  AW012: "closed",
  AW013: "inPast",
  AW014: "invalidDuration",
  AW015: "resourceUnavailable",
  AW016: "noPrice",
  AW020: "invalidTransition",
  AW022: "conflicts",
  AW023: "notFound",
  AW024: "reasonRequired",
  AW040: "invalidTransition",
  AW041: "outsideContract",
  AW042: "alreadyAllocated",
  AW043: "noSlots",
};
export function opsErrorKey(e: unknown): string {
  const err = e as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = err?.cause?.code ?? err?.code;
  return (typeof code === "string" && ERRORS[code]) || "generic";
}
