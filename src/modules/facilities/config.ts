/**
 * Facility configuration as data (D-034). The client-confirmed Al Wasl layout
 * (B-02) is loaded with `pnpm facilities:import`; demo data uses the same path.
 * Pure schema + apply function (operator scripts and tests; not the web app).
 */
import type postgres from "postgres";
import { z } from "zod";

const code = z.string().regex(/^[A-Z0-9-]{2,24}$/);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const weekdays = z.array(z.number().int().min(1).max(7)).min(1);

export const facilityConfigSchema = z
  .object({
    organizationSlug: z.string().min(3),
    isDemo: z.boolean().default(false),
    /** Required for real (non-demo) imports: who at Al Wasl confirmed this layout, and when (B-02). */
    confirmedBy: z.string().min(2).optional(),
    confirmedOn: z.iso.date().optional(),
    venue: z.object({ nameEn: z.string().min(2), nameAr: z.string().min(2), timezone: z.string().optional() }),
    units: z.array(z.object({ code, nameEn: z.string().min(1), nameAr: z.string().min(1) })).min(1),
    facilities: z
      .array(
        z.object({
          sport: z.enum(["football", "multi_sport"]),
          category: z.string().regex(/^[a-z0-9_]{2,40}$/),
          nameEn: z.string().min(2),
          nameAr: z.string().min(2),
          resources: z
            .array(
              z.object({
                code,
                nameEn: z.string().min(1),
                nameAr: z.string().min(1),
                units: z.array(code).min(1),
                slotMinutes: z.union([z.literal(15), z.literal(30), z.literal(60)]).default(30),
                minDurationMinutes: z.number().int().positive().default(60),
                maxDurationMinutes: z.number().int().positive().default(180),
                bufferMinutes: z.number().int().min(0).max(120).default(0),
                capacityPlayers: z.number().int().positive().optional(),
                isOnlineBookable: z.boolean().default(false),
                status: z.enum(["active", "inactive"]).default("active"),
              }),
            )
            .min(1),
        }),
      )
      .min(1),
    operatingHours: z.array(z.object({ weekdays, opens: hhmm, closes: hhmm })).min(1),
    pricing: z.array(
      z.object({
        resource: code,
        name: z.string().min(2),
        weekdays,
        start: hhmm,
        end: hhmm,
        /** Minor units (fils). null is rejected: prices must be confirmed, never assumed. */
        pricePerSlotMinor: z.number().int().min(0),
        currency: z.string().regex(/^[A-Z]{3}$/).default("AED"),
        taxInclusive: z.boolean().default(true),
        isPeak: z.boolean().default(false),
        priority: z.number().int().default(0),
      }),
    ),
  })
  .superRefine((c, ctx) => {
    if (!c.isDemo && (!c.confirmedBy || !c.confirmedOn)) {
      ctx.addIssue({
        code: "custom",
        path: ["confirmedBy"],
        message: "real configurations need confirmedBy and confirmedOn (client sign-off of the facility layout, B-02)",
      });
    }
    const unitCodes = new Set(c.units.map((u) => u.code));
    if (unitCodes.size !== c.units.length) ctx.addIssue({ code: "custom", path: ["units"], message: "duplicate unit code" });
    const resources = c.facilities.flatMap((f) => f.resources);
    const resourceCodes = new Set(resources.map((r) => r.code));
    if (resourceCodes.size !== resources.length) {
      ctx.addIssue({ code: "custom", path: ["facilities"], message: "duplicate resource code" });
    }
    resources.forEach((r) => {
      r.units.forEach((u) => {
        if (!unitCodes.has(u)) ctx.addIssue({ code: "custom", path: ["facilities"], message: `${r.code}: unknown unit ${u}` });
      });
      if (r.minDurationMinutes > r.maxDurationMinutes || r.minDurationMinutes % r.slotMinutes || r.maxDurationMinutes % r.slotMinutes) {
        ctx.addIssue({ code: "custom", path: ["facilities"], message: `${r.code}: durations must be slot multiples with min ≤ max` });
      }
    });
    c.pricing.forEach((p, i) => {
      if (!resourceCodes.has(p.resource)) {
        ctx.addIssue({ code: "custom", path: ["pricing", i, "resource"], message: `unknown resource ${p.resource}` });
      }
      if (p.end !== "00:00" && p.end <= p.start) {
        ctx.addIssue({ code: "custom", path: ["pricing", i, "end"], message: "end must be after start (00:00 = midnight)" });
      }
    });
    const covered = new Set(c.operatingHours.flatMap((h) => h.weekdays));
    if (covered.size !== c.operatingHours.reduce((n, h) => n + h.weekdays.length, 0)) {
      ctx.addIssue({ code: "custom", path: ["operatingHours"], message: "a weekday appears in more than one entry" });
    }
  });

export type FacilityConfig = z.infer<typeof facilityConfigSchema>;

/** Inserts a validated configuration in ONE transaction (privileged connection). */
export async function applyFacilityConfig(sql: postgres.Sql, config: FacilityConfig) {
  const demo = config.isDemo;
  return sql.begin(async (tx) => {
    const [org] = await tx`select id from app.organizations where slug = ${config.organizationSlug}`;
    if (!org) throw new Error(`organization ${config.organizationSlug} not found`);
    const orgId = org.id as string;
    const [existing] = await tx`select count(*)::int as n from app.facilities where organization_id = ${orgId}`;
    if ((existing!.n as number) > 0) throw new Error("organization already has facilities; refusing to duplicate");
    if (!demo) {
      await tx`select set_config('app.audit_reason', ${`Facility layout confirmed by ${config.confirmedBy} on ${config.confirmedOn}`}, true)`;
    }

    let [venue] = await tx`select id from app.venues where organization_id = ${orgId} and name_en = ${config.venue.nameEn}`;
    if (!venue) {
      [venue] = await tx`insert into app.venues (organization_id, name_en, name_ar, timezone, is_demo)
                         values (${orgId}, ${config.venue.nameEn}, ${config.venue.nameAr}, ${config.venue.timezone ?? null}, ${demo})
                         returning id`;
    }
    const venueId = venue!.id as string;

    const units: Record<string, string> = {};
    for (const u of config.units) {
      const [row] = await tx`insert into app.physical_units (organization_id, venue_id, code, name_en, name_ar, is_demo)
                             values (${orgId}, ${venueId}, ${u.code}, ${u.nameEn}, ${u.nameAr}, ${demo}) returning id`;
      units[u.code] = row!.id as string;
    }

    const resources: Record<string, string> = {};
    let order = 0;
    for (const f of config.facilities) {
      const [fac] = await tx`insert into app.facilities (organization_id, venue_id, sport_key, category, name_en, name_ar, display_order, is_demo)
                             values (${orgId}, ${venueId}, ${f.sport}, ${f.category}, ${f.nameEn}, ${f.nameAr}, ${order++}, ${demo})
                             returning id`;
      for (const r of f.resources) {
        const [res] = await tx`insert into app.facility_resources (organization_id, facility_id, code, name_en, name_ar, capacity_players,
                                  slot_minutes, min_duration_minutes, max_duration_minutes, buffer_minutes, is_online_bookable, status, is_demo)
                               values (${orgId}, ${fac!.id as string}, ${r.code}, ${r.nameEn}, ${r.nameAr}, ${r.capacityPlayers ?? null},
                                       ${r.slotMinutes}, ${r.minDurationMinutes}, ${r.maxDurationMinutes}, ${r.bufferMinutes},
                                       ${r.isOnlineBookable}, ${r.status}, ${demo})
                               returning id`;
        resources[r.code] = res!.id as string;
        for (const uc of r.units) {
          await tx`insert into app.facility_resource_mappings (organization_id, resource_id, physical_unit_id)
                   values (${orgId}, ${resources[r.code]!}, ${units[uc]!})`;
        }
      }
    }

    for (const h of config.operatingHours) {
      for (const wd of h.weekdays) {
        await tx`insert into app.operating_hours (organization_id, venue_id, weekday, opens_at, closes_at, closes_next_day)
                 values (${orgId}, ${venueId}, ${wd}, ${h.opens}, ${h.closes}, ${h.closes <= h.opens})`;
      }
    }

    for (const p of config.pricing) {
      await tx`insert into app.pricing_rules (organization_id, resource_id, name, priority, weekdays, start_time, end_time,
                 price_per_slot_minor, currency, tax_inclusive, is_peak, is_demo)
               values (${orgId}, ${resources[p.resource]!}, ${p.name}, ${p.priority}, ${p.weekdays}, ${p.start}, ${p.end},
                       ${p.pricePerSlotMinor}, ${p.currency}, ${p.taxInclusive}, ${p.isPeak}, ${demo})`;
    }

    return { organizationId: orgId, venueId, units: Object.keys(units).length, resources: Object.keys(resources).length };
  });
}

/** The REPORTED Al Wasl layout (unconfirmed, B-02) with obviously fake DEMO prices. */
export function demoFacilityConfig(organizationSlug: string): FacilityConfig {
  const all = [1, 2, 3, 4, 5, 6, 7];
  const THIRDS = ["A", "B", "C"] as const;
  // Each indoor pitch splits into three mini pitches (owner, 2026-11-30): the pitch consumes its own ground plus its
  // three thirds, a mini pitch only its third — so 1A, 1B and 1C can run side by side, and each blocks Pitch 1 / Full Dome.
  const pitch = (n: number) => ({
    code: `PITCH-${n}`, nameEn: `DEMO Pitch ${n} (6-a-side)`, nameAr: `ملعب ${n} (تجريبي)`, units: [`IN-${n}`, ...THIRDS.map((x) => `IN-${n}${x}`)],
    slotMinutes: 30 as const, minDurationMinutes: 60, maxDurationMinutes: 180, bufferMinutes: 0, capacityPlayers: 12,
    isOnlineBookable: false, status: "active" as const,
  });
  const mini = (n: number, x: string) => ({
    code: `PITCH-${n}${x}`, nameEn: `DEMO Pitch ${n}${x} (mini)`, nameAr: `ملعب ${n}${x} (مصغّر، تجريبي)`, units: [`IN-${n}${x}`],
    slotMinutes: 30 as const, minDurationMinutes: 60, maxDurationMinutes: 180, bufferMinutes: 0,
    isOnlineBookable: false, status: "active" as const,
  });
  const minis = [1, 2, 3].flatMap((n) => THIRDS.map((x) => mini(n, x)));
  const prices = (resource: string, factor: number) => [
    { resource, name: "DEMO off-peak (not a real price)", weekdays: all, start: "08:00", end: "17:00", pricePerSlotMinor: 10000 * factor, currency: "AED", taxInclusive: true, isPeak: false, priority: 0 },
    { resource, name: "DEMO peak (not a real price)", weekdays: all, start: "17:00", end: "00:00", pricePerSlotMinor: 15000 * factor, currency: "AED", taxInclusive: true, isPeak: true, priority: 0 },
    { resource, name: "DEMO late (not a real price)", weekdays: all, start: "00:00", end: "02:00", pricePerSlotMinor: 15000 * factor, currency: "AED", taxInclusive: true, isPeak: true, priority: 0 },
  ];
  return {
    organizationSlug,
    isDemo: true,
    venue: { nameEn: "DEMO Main Venue", nameAr: "المرفق الرئيسي (تجريبي)" },
    units: [
      { code: "IN-1", nameEn: "DEMO Indoor area 1", nameAr: "المنطقة الداخلية 1" },
      { code: "IN-2", nameEn: "DEMO Indoor area 2", nameAr: "المنطقة الداخلية 2" },
      { code: "IN-3", nameEn: "DEMO Indoor area 3", nameAr: "المنطقة الداخلية 3" },
      ...[1, 2, 3].flatMap((n) => THIRDS.map((x) => ({ code: `IN-${n}${x}`, nameEn: `DEMO Indoor area ${n}${x}`, nameAr: `المنطقة الداخلية ${n}${x}` }))),
      { code: "OUT-1", nameEn: "DEMO Outdoor area 1", nameAr: "المنطقة الخارجية 1" },
      { code: "OUT-2", nameEn: "DEMO Outdoor area 2", nameAr: "المنطقة الخارجية 2" },
      { code: "PARTY-1", nameEn: "DEMO Party area", nameAr: "منطقة الحفلات" },
    ],
    facilities: [
      {
        sport: "football", category: "indoor_football", nameEn: "DEMO Indoor football", nameAr: "كرة قدم داخلية (تجريبي)",
        resources: [
          pitch(1), pitch(2), pitch(3),
          ...minis,
          { code: "FULL-DOME", nameEn: "DEMO Full Dome", nameAr: "القبة كاملة (تجريبي)", units: [1, 2, 3].flatMap((n) => [`IN-${n}`, ...THIRDS.map((x) => `IN-${n}${x}`)]),
            slotMinutes: 30, minDurationMinutes: 60, maxDurationMinutes: 180, bufferMinutes: 0, capacityPlayers: 18, isOnlineBookable: false, status: "active" },
        ],
      },
      {
        sport: "football", category: "outdoor_football", nameEn: "DEMO Outdoor football", nameAr: "كرة قدم خارجية (تجريبي)",
        resources: [
          { code: "OUTDOOR-5", nameEn: "DEMO Outdoor 1 (5-a-side)", nameAr: "ملعب خارجي 1 (تجريبي)", units: ["OUT-1"],
            slotMinutes: 30, minDurationMinutes: 60, maxDurationMinutes: 180, bufferMinutes: 15, capacityPlayers: 10, isOnlineBookable: false, status: "active" },
          { code: "OUTDOOR-2", nameEn: "DEMO Outdoor 2 (5-a-side)", nameAr: "ملعب خارجي 2 (تجريبي)", units: ["OUT-2"],
            slotMinutes: 30, minDurationMinutes: 60, maxDurationMinutes: 180, bufferMinutes: 15, capacityPlayers: 10, isOnlineBookable: false, status: "active" },
        ],
      },
      {
        sport: "multi_sport", category: "party_area", nameEn: "DEMO Fun sports party area", nameAr: "منطقة الحفلات (تجريبي)",
        resources: [
          { code: "PARTY", nameEn: "DEMO Party area", nameAr: "منطقة الحفلات (تجريبي)", units: ["PARTY-1"],
            slotMinutes: 60, minDurationMinutes: 120, maxDurationMinutes: 240, bufferMinutes: 30, isOnlineBookable: false, status: "active" },
        ],
      },
    ],
    operatingHours: [{ weekdays: all, opens: "08:00", closes: "02:00" }],
    pricing: [...prices("PITCH-1", 1), ...prices("PITCH-2", 1), ...prices("PITCH-3", 1), ...prices("FULL-DOME", 3), ...minis.flatMap((m) => prices(m.code, 0.5)), ...prices("OUTDOOR-5", 1), ...prices("OUTDOOR-2", 1)],
  };
}
