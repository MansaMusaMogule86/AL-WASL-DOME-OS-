/** Validation for the academy directory (D-045). Mirrors the CHECK constraints in migration 0900. */
import { z } from "zod";
import {
  ACADEMY_CATEGORIES, CONTACT_ROLES, PIPELINE_STAGES, RELATIONSHIP_STATUSES, SOURCE_OUTCOMES, SOURCE_TYPES,
  VERIFICATION_STATUSES,
} from "@/modules/academies/constants";

const optionalText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(max).optional());
const https = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().trim().max(max).regex(/^https:\/\/\S{3,}$/, "httpsOnly").optional());
const email = z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z.string().trim().toLowerCase().regex(/^[^@\s]{1,64}@[^@\s]{3,255}$/, "invalidEmail").optional());
/** Accepts "+971 55 730 1090" style input; stores E.164. */
export const phone = z.preprocess(
  (v) => (typeof v === "string" ? (v.replace(/[\s()-]/g, "") || undefined) : v),
  z.string().regex(/^\+[1-9][0-9]{6,14}$/, "invalidPhone").optional(),
);
const age = z.preprocess((v) => (v === "" || v == null ? undefined : Number(v)), z.number().int().min(2).max(99).optional());
const list = (max: number) =>
  z.preprocess((v) => (typeof v === "string" ? v.split(/[,\n]/).map((s) => s.trim()).filter(Boolean) : v),
    z.array(z.string().min(1).max(120)).max(max).default([]));
const weekdays = z.preprocess(
  (v) => (typeof v === "string" ? [v] : v ?? []),
  z.array(z.coerce.number().int().min(1).max(7)).max(7),
).transform((d) => [...new Set(d)].sort());

export const academyInput = z
  .object({
    nameEn: z.string().trim().min(2).max(160),
    nameAr: optionalText(160),
    legalName: optionalText(200),
    category: z.enum(ACADEMY_CATEGORIES),
    relationshipStatus: z.enum(RELATIONSHIP_STATUSES).default("prospective"),
    verificationStatus: z.enum(VERIFICATION_STATUSES).default("unverified"),
    pipelineStage: z.enum(PIPELINE_STAGES).default("research_lead"),
    website: https(300),
    email,
    phone,
    locationNote: optionalText(300),
    programs: list(20),
    advertisedAgeMin: age,
    advertisedAgeMax: age,
    advertisedWeekdays: weekdays.default([]),
    advertisedHours: optionalText(120),
    color: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^#[0-9a-f]{6}$/).optional()),
    notes: optionalText(4000),
  })
  .refine((a) => a.advertisedAgeMin == null || a.advertisedAgeMax == null || a.advertisedAgeMin <= a.advertisedAgeMax, {
    path: ["advertisedAgeMax"],
    message: "ageRange",
  });
export type AcademyInput = z.infer<typeof academyInput>;

export const contactInput = z
  .object({
    fullName: z.string().trim().min(2).max(160),
    role: z.enum(CONTACT_ROLES),
    email,
    phone,
    isPrimary: z.preprocess((v) => v === "on" || v === true || v === "true", z.boolean()).default(false),
    notes: optionalText(2000),
  })
  .refine((c) => c.email || c.phone, { path: ["phone"], message: "emailOrPhone" });

export const sourceInput = z
  .object({
    sourceType: z.enum(SOURCE_TYPES),
    url: https(500),
    checkedOn: z.preprocess((v) => (v === "" ? undefined : v), z.iso.date().optional()),
    outcome: z.enum(SOURCE_OUTCOMES),
    summary: z.string().trim().min(3).max(2000),
  })
  .refine((s) => s.outcome === "not_checked" || s.checkedOn, { path: ["checkedOn"], message: "checkedOnRequired" });

export const SORTS = ["name", "updated", "status", "verification"] as const;
export const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  relationship: z.enum(RELATIONSHIP_STATUSES).optional().catch(undefined),
  verification: z.enum(VERIFICATION_STATUSES).optional().catch(undefined),
  category: z.enum(ACADEMY_CATEGORIES).optional().catch(undefined),
  archived: z.enum(["0", "1"]).default("0").catch("0"),
  sort: z.enum(SORTS).default("name").catch("name"),
  page: z.coerce.number().int().min(1).max(1000).default(1).catch(1),
  pageSize: z.coerce.number().int().min(5).max(100).default(20).catch(20),
});
export type ListQuery = z.infer<typeof listQuery>;

/** Research file loaded by `pnpm academies:import` (docs/research/academies.preliminary.json). */
export const researchFile = z.object({
  academies: z.array(
    academyInput.and(
      z.object({
        sources: z.array(sourceInput).min(1),
      }),
    ),
  ).min(1),
});
export type ResearchFile = z.infer<typeof researchFile>;
