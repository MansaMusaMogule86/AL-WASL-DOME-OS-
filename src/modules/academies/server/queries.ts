import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { asCurrentUser, can, type StaffActor } from "@/lib/auth/actor";
import type { AcademyLogoMode } from "../logos";
import type { ListQuery } from "../schemas";

type Row = Record<string, unknown>;
const run = (actor: StaffActor, q: SQL) =>
  asCurrentUser(actor.claims, async (tx) => (await tx.execute(q)) as unknown as Row[]);
const iso = (v: unknown) => (v == null ? null : new Date(String(v)).toISOString());
const str = (v: unknown) => (v == null ? null : String(v));
const logoMode = (v: unknown): AcademyLogoMode =>
  v === "custom" || v === "none" ? v : "default";

export interface AcademyRow {
  id: string;
  slug: string;
  nameEn: string;
  nameAr: string | null;
  legalName: string | null;
  category: string;
  relationshipStatus: string;
  verificationStatus: string;
  pipelineStage: string;
  website: string | null;
  email: string | null;
  phone: string | null;
  locationNote: string | null;
  programs: string[];
  advertisedAgeMin: number | null;
  advertisedAgeMax: number | null;
  advertisedWeekdays: number[];
  advertisedHours: string | null;
  color: string | null;
  logoMode: AcademyLogoMode;
  logoStoragePath: string | null;
  notes: string | null;
  isDemo: boolean;
  archivedAt: string | null;
  updatedAt: string;
  primaryContact: { name: string; phone: string | null; email: string | null } | null;
  sourceCount: number;
  lastCheckedOn: string | null;
}

export interface AcademySummary {
  id: string;
  slug: string;
  nameEn: string;
  nameAr: string | null;
  category: string;
  relationshipStatus: string;
  verificationStatus: string;
  color: string | null;
  logoMode: AcademyLogoMode;
  logoStoragePath: string | null;
}

const ACADEMY_SELECT = sql`
  select a.*,
         pc.full_name as pc_name, pc.phone as pc_phone, pc.email as pc_email,
         (select count(*)::int from app.academy_verification_sources s where s.academy_id = a.id) as source_count,
         (select max(s.checked_on)::text from app.academy_verification_sources s where s.academy_id = a.id) as last_checked_on
    from app.academies a
    left join lateral (
      select c.full_name, c.phone, c.email from app.academy_contacts c
       where c.academy_id = a.id and c.archived_at is null
       order by c.is_primary desc, c.created_at limit 1
    ) pc on true`;

function toAcademy(r: Row): AcademyRow {
  return {
    id: String(r.id),
    slug: String(r.slug),
    nameEn: String(r.name_en),
    nameAr: str(r.name_ar),
    legalName: str(r.legal_name),
    category: String(r.category),
    relationshipStatus: String(r.relationship_status),
    verificationStatus: String(r.verification_status),
    pipelineStage: String(r.pipeline_stage),
    website: str(r.website),
    email: str(r.email),
    phone: str(r.phone),
    locationNote: str(r.location_note),
    programs: (r.programs as string[] | null) ?? [],
    advertisedAgeMin: r.advertised_age_min == null ? null : Number(r.advertised_age_min),
    advertisedAgeMax: r.advertised_age_max == null ? null : Number(r.advertised_age_max),
    advertisedWeekdays: ((r.advertised_weekdays as number[] | null) ?? []).map(Number),
    advertisedHours: str(r.advertised_hours),
    color: str(r.color),
    logoMode: logoMode(r.logo_mode),
    logoStoragePath: str(r.logo_storage_path),
    notes: str(r.notes),
    isDemo: Boolean(r.is_demo),
    archivedAt: iso(r.archived_at),
    updatedAt: iso(r.updated_at)!,
    primaryContact: r.pc_name ? { name: String(r.pc_name), phone: str(r.pc_phone), email: str(r.pc_email) } : null,
    sourceCount: Number(r.source_count ?? 0),
    lastCheckedOn: str(r.last_checked_on),
  };
}

const ORDER: Record<ListQuery["sort"], SQL> = {
  name: sql`lower(a.name_en)`,
  updated: sql`a.updated_at desc`,
  status: sql`a.relationship_status, lower(a.name_en)`,
  verification: sql`a.verification_status, lower(a.name_en)`,
};

/** Escape LIKE wildcards so user input is matched literally. */
const likeTerm = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export async function listAcademies(actor: StaffActor, q: ListQuery): Promise<{ rows: AcademyRow[]; total: number }> {
  const org = actor.organization.organizationId;
  const where = sql.join(
    [
      sql`a.organization_id = ${org}::uuid`,
      q.archived === "1" ? sql`a.archived_at is not null` : sql`a.archived_at is null`,
      q.relationship ? sql`a.relationship_status = ${q.relationship}` : null,
      q.verification ? sql`a.verification_status = ${q.verification}` : null,
      q.category ? sql`a.category = ${q.category}` : null,
      q.q
        ? sql`(a.name_en ilike ${likeTerm(q.q)} or a.name_ar ilike ${likeTerm(q.q)} or a.legal_name ilike ${likeTerm(q.q)}
               or a.email ilike ${likeTerm(q.q)} or a.phone ilike ${likeTerm(q.q)} or exists (
                 select 1 from app.academy_contacts c where c.academy_id = a.id and c.archived_at is null
                   and (c.full_name ilike ${likeTerm(q.q)} or c.email ilike ${likeTerm(q.q)} or c.phone ilike ${likeTerm(q.q)})))`
        : null,
    ].filter((x): x is SQL => x !== null),
    sql` and `,
  );
  const [rows, count] = await Promise.all([
    run(actor, sql`${ACADEMY_SELECT} where ${where} order by ${ORDER[q.sort]}
                   limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`),
    run(actor, sql`select count(*)::int as n from app.academies a where ${where}`),
  ]);
  return { rows: rows.map(toAcademy), total: Number(count[0]?.n ?? 0) };
}

export interface ContactRow {
  id: string; academyId: string; academySlug: string; academyName: string; academyColor: string | null;
  academyLogoMode: AcademyLogoMode; academyLogoStoragePath: string | null;
  fullName: string; role: string;
  email: string | null; phone: string | null; isPrimary: boolean; notes: string | null; archivedAt: string | null;
}
const toContact = (r: Row): ContactRow => ({
  id: String(r.id), academyId: String(r.academy_id), academySlug: String(r.academy_slug ?? ""),
  academyName: String(r.academy_name), academyColor: str(r.academy_color),
  academyLogoMode: logoMode(r.academy_logo_mode), academyLogoStoragePath: str(r.academy_logo_storage_path),
  fullName: String(r.full_name),
  role: String(r.role), email: str(r.email), phone: str(r.phone), isPrimary: Boolean(r.is_primary), notes: str(r.notes),
  archivedAt: iso(r.archived_at),
});

export interface SourceRow {
  id: string; sourceType: string; url: string | null; checkedOn: string | null; outcome: string; summary: string; createdAt: string;
}

export interface ActivityRow { id: string; at: string; action: string; entityType: string; actorType: string; reason: string | null }

export async function getAcademy(actor: StaffActor, id: string) {
  const org = actor.organization.organizationId;
  const [a] = await run(actor, sql`${ACADEMY_SELECT} where a.organization_id = ${org}::uuid and a.id = ${id}::uuid`);
  if (!a) return null;
  const [contacts, sources] = await Promise.all([
    run(actor, sql`select c.*, ${String(a.name_en)} as academy_name, ${String(a.slug)} as academy_slug,
                          ${str(a.color)} as academy_color, ${logoMode(a.logo_mode)} as academy_logo_mode,
                          ${str(a.logo_storage_path)} as academy_logo_storage_path
                     from app.academy_contacts c
                    where c.academy_id = ${id}::uuid order by c.archived_at nulls first, c.is_primary desc, c.full_name`),
    run(actor, sql`select * from app.academy_verification_sources where academy_id = ${id}::uuid
                   order by checked_on desc nulls last, created_at desc`),
  ]);
  return {
    academy: toAcademy(a),
    contacts: contacts.map(toContact),
    sources: sources.map((s): SourceRow => ({
      id: String(s.id), sourceType: String(s.source_type), url: str(s.url),
      checkedOn: s.checked_on == null ? null : String(s.checked_on).slice(0, 10), outcome: String(s.outcome),
      summary: String(s.summary), createdAt: iso(s.created_at)!,
    })),
  };
}

export async function listAllContacts(actor: StaffActor, q?: string): Promise<ContactRow[]> {
  const org = actor.organization.organizationId;
  const rows = await run(actor, sql`
    select c.*, a.name_en as academy_name, a.slug as academy_slug, a.color as academy_color,
           a.logo_mode as academy_logo_mode, a.logo_storage_path as academy_logo_storage_path
      from app.academy_contacts c join app.academies a on a.id = c.academy_id
     where c.organization_id = ${org}::uuid and c.archived_at is null and a.archived_at is null
       ${q ? sql`and (c.full_name ilike ${likeTerm(q)} or c.email ilike ${likeTerm(q)} or c.phone ilike ${likeTerm(q)}
                      or a.name_en ilike ${likeTerm(q)})` : sql``}
     order by lower(a.name_en), c.is_primary desc, c.full_name
     limit 500`);
  return rows.map(toContact);
}

/** Lightweight academy list for global search, overview widgets, and selectors. */
export async function listAcademySummaries(actor: StaffActor, limit = 100): Promise<AcademySummary[]> {
  if (!can(actor, "academies.read")) return [];
  const org = actor.organization.organizationId;
  const rows = await run(actor, sql`
    select id, slug, name_en, name_ar, category, relationship_status, verification_status,
           color, logo_mode, logo_storage_path
      from app.academies
     where organization_id = ${org}::uuid and archived_at is null
     order by lower(name_en)
     limit ${limit}`);
  return rows.map((r) => ({
    id: String(r.id),
    slug: String(r.slug),
    nameEn: String(r.name_en),
    nameAr: str(r.name_ar),
    category: String(r.category),
    relationshipStatus: String(r.relationship_status),
    verificationStatus: String(r.verification_status),
    color: str(r.color),
    logoMode: logoMode(r.logo_mode),
    logoStoragePath: str(r.logo_storage_path),
  }));
}

/** Academy-specific audit history (needs audit.read; RLS on audit_logs enforces it too). */
export async function academyActivity(actor: StaffActor, academyId?: string, limit = 50): Promise<ActivityRow[] | null> {
  if (!can(actor, "audit.read")) return null;
  const org = actor.organization.organizationId;
  const rows = await run(actor, sql`
    select l.id, l.occurred_at, l.action, l.entity_type, l.actor_type, l.reason
      from app.audit_logs l
     where l.organization_id = ${org}::uuid
       and l.entity_type in ('academies','academy_contacts','academy_verification_sources')
       ${academyId ? sql`and (l.entity_id = ${academyId} or coalesce(l.after, l.before) ->> 'academy_id' = ${academyId})` : sql``}
     order by l.occurred_at desc, l.id desc
     limit ${limit}`);
  return rows.map((r) => ({
    id: String(r.id), at: iso(r.occurred_at)!, action: String(r.action), entityType: String(r.entity_type),
    actorType: String(r.actor_type), reason: str(r.reason),
  }));
}

export interface AcademyOverview {
  total: number;
  activeVerified: number;
  archived: number;
  byRelationship: Record<string, number>;
  byVerification: Record<string, number>;
  byPipeline: Record<string, number>;
  contacts: number;
  sources: number;
  demo: boolean;
}

export async function academyOverview(actor: StaffActor): Promise<AcademyOverview> {
  const org = actor.organization.organizationId;
  const [rows, extra] = await Promise.all([
    run(actor, sql`select relationship_status, verification_status, pipeline_stage, archived_at is not null as archived, is_demo
                     from app.academies where organization_id = ${org}::uuid`),
    run(actor, sql`select (select count(*)::int from app.academy_contacts where organization_id = ${org}::uuid and archived_at is null) as contacts,
                          (select count(*)::int from app.academy_verification_sources where organization_id = ${org}::uuid) as sources`),
  ]);
  const live = rows.filter((r) => !r.archived);
  const tally = (key: string) =>
    live.reduce<Record<string, number>>((acc, r) => ({ ...acc, [String(r[key])]: (acc[String(r[key])] ?? 0) + 1 }), {});
  return {
    total: live.length,
    activeVerified: live.filter((r) => r.relationship_status === "active_tenant" && r.verification_status === "verified").length,
    archived: rows.length - live.length,
    byRelationship: tally("relationship_status"),
    byVerification: tally("verification_status"),
    byPipeline: tally("pipeline_stage"),
    contacts: Number(extra[0]?.contacts ?? 0),
    sources: Number(extra[0]?.sources ?? 0),
    demo: rows.length > 0 && rows.every((r) => Boolean(r.is_demo)),
  };
}
