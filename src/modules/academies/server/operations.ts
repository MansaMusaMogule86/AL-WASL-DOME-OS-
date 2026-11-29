import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";
import { businessDayRange, type BusinessDate } from "@/lib/dates";
import type { ContractStatus } from "../operations";

/** Read model for the academy operational set (D-048). Every query runs as the current user under RLS. */
type Row = Record<string, unknown>;
const run = (actor: StaffActor, q: SQL) => asCurrentUser(actor.claims, async (tx) => (await tx.execute(q)) as unknown as Row[]);
const str = (v: unknown) => (v == null ? null : String(v));
const num = (v: unknown) => (v == null ? 0 : Number(v));
const day = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const iso = (v: unknown) => (v == null ? null : new Date(String(v)).toISOString());

export interface AcademyRef {
  id: string;
  name: string;
  slug: string;
  color: string | null;
  logoMode: string;
  logoStoragePath: string | null;
}
const ACADEMY_COLS = sql`a.id as academy_id, a.name_en as academy_name, a.slug as academy_slug, a.color as academy_color,
                         a.logo_mode as academy_logo_mode, a.logo_storage_path as academy_logo_storage_path`;
const academyRef = (r: Row): AcademyRef => ({
  id: String(r.academy_id),
  name: String(r.academy_name),
  slug: String(r.academy_slug),
  color: str(r.academy_color),
  logoMode: String(r.academy_logo_mode ?? "default"),
  logoStoragePath: str(r.academy_logo_storage_path),
});

// ------------------------------------------------------------------ settings
export interface AcademySettings {
  renewalReminderDays: number;
  defaultSessionMinutes: number;
  defaultResourceId: string | null;
  managersCanApprove: boolean;
  showAdvertisedSchedules: boolean;
  updatedAt: string | null;
}
export const DEFAULT_SETTINGS: AcademySettings = {
  renewalReminderDays: 30,
  defaultSessionMinutes: 90,
  defaultResourceId: null,
  managersCanApprove: false,
  showAdvertisedSchedules: true,
  updatedAt: null,
};
export async function getAcademySettings(actor: StaffActor): Promise<AcademySettings> {
  const [r] = await run(actor, sql`select * from app.academy_settings where organization_id = ${actor.organization.organizationId}::uuid`);
  if (!r) return DEFAULT_SETTINGS;
  return {
    renewalReminderDays: num(r.renewal_reminder_days),
    defaultSessionMinutes: num(r.default_session_minutes),
    defaultResourceId: str(r.default_resource_id),
    managersCanApprove: Boolean(r.managers_can_approve),
    showAdvertisedSchedules: Boolean(r.show_advertised_schedules),
    updatedAt: iso(r.updated_at),
  };
}

// ----------------------------------------------------------------- contracts
export interface ContractRow {
  id: string;
  reference: string;
  title: string;
  status: ContractStatus;
  version: number;
  startsOn: string;
  endsOn: string;
  billingBasis: string;
  rateMinor: string | null;
  depositMinor: string | null;
  currency: string;
  academy: AcademyRef;
  slotCount: number;
  upcomingSessions: number;
}
const contractRow = (r: Row): ContractRow => ({
  id: String(r.id),
  reference: String(r.reference),
  title: String(r.title),
  status: String(r.status) as ContractStatus,
  version: num(r.version),
  startsOn: day(r.starts_on)!,
  endsOn: day(r.ends_on)!,
  billingBasis: String(r.billing_basis),
  rateMinor: str(r.rate_minor),
  depositMinor: str(r.deposit_minor),
  currency: String(r.currency),
  academy: academyRef(r),
  slotCount: num(r.slot_count),
  upcomingSessions: num(r.upcoming_sessions),
});
const CONTRACT_SELECT = sql`
  select k.id, k.reference, k.title, k.status, k.version, k.starts_on, k.ends_on, k.billing_basis,
         k.rate_minor::text as rate_minor, k.deposit_minor::text as deposit_minor, k.currency, ${ACADEMY_COLS},
         (select count(*) from app.academy_contract_slots s where s.contract_id = k.id and s.removed_at is null) as slot_count,
         (select count(*) from app.bookings b join app.recurring_bookings rb on rb.id = b.recurring_booking_id
           where rb.academy_contract_id = k.id and lower(b.period) > now()
             and b.status in ('confirmed','held','pending_payment')) as upcoming_sessions
    from app.academy_contracts k join app.academies a on a.id = k.academy_id`;

export async function listContracts(actor: StaffActor, f: { status?: string; academyId?: string } = {}) {
  const rows = await run(actor, sql`${CONTRACT_SELECT}
    where k.organization_id = ${actor.organization.organizationId}::uuid
      ${f.status ? sql`and k.status = ${f.status}` : sql``}
      ${f.academyId ? sql`and k.academy_id = ${f.academyId}::uuid` : sql``}
    order by (k.status in ('ended','terminated')), k.ends_on, lower(a.name_en)
    limit 500`);
  return rows.map(contractRow);
}

export interface ContractDetail extends ContractRow {
  holidayDates: string[];
  termsNotes: string | null;
  statusReason: string | null;
  approvedAt: string | null;
  supersedesId: string | null;
  successorId: string | null;
  slots: { id: string; resourceId: string; resourceName: string; weekday: number; startTime: string; durationMinutes: number }[];
  series: { id: string; slotId: string | null; validFrom: string; validTo: string; status: string; total: number; upcoming: number; cancelled: number; held: number }[];
}
export async function getContract(actor: StaffActor, id: string): Promise<ContractDetail | null> {
  const org = actor.organization.organizationId;
  const [r] = await run(actor, sql`${CONTRACT_SELECT} where k.id = ${id}::uuid and k.organization_id = ${org}::uuid`);
  if (!r) return null;
  const [extra] = await run(actor, sql`
    select k.holiday_dates::text[] as holiday_dates, k.terms_notes, k.status_reason, k.approved_at, k.supersedes_id,
           (select n.id from app.academy_contracts n where n.supersedes_id = k.id) as successor_id
      from app.academy_contracts k where k.id = ${id}::uuid`);
  const slots = await run(actor, sql`
    select s.id, s.resource_id, r.name_en as resource_name, s.weekday, to_char(s.start_time, 'HH24:MI') as start_time, s.duration_minutes
      from app.academy_contract_slots s join app.facility_resources r on r.id = s.resource_id
     where s.contract_id = ${id}::uuid and s.removed_at is null order by s.weekday, s.start_time`);
  const series = await run(actor, sql`
    select rb.id, rb.academy_contract_slot_id, rb.valid_from, rb.valid_to, rb.status,
           count(b.id) as total,
           count(b.id) filter (where lower(b.period) > now() and b.status in ('confirmed','held','pending_payment')) as upcoming,
           count(b.id) filter (where b.status = 'cancelled') as cancelled,
           count(b.id) filter (where b.status in ('checked_in','completed')) as held
      from app.recurring_bookings rb left join app.bookings b on b.recurring_booking_id = rb.id
     where rb.academy_contract_id = ${id}::uuid group by rb.id order by rb.valid_from`);
  return {
    ...contractRow(r),
    holidayDates: ((extra?.holiday_dates as string[] | null) ?? []).map(String),
    termsNotes: str(extra?.terms_notes),
    statusReason: str(extra?.status_reason),
    approvedAt: iso(extra?.approved_at),
    supersedesId: str(extra?.supersedes_id),
    successorId: str(extra?.successor_id),
    slots: slots.map((s) => ({
      id: String(s.id),
      resourceId: String(s.resource_id),
      resourceName: String(s.resource_name),
      weekday: num(s.weekday),
      startTime: String(s.start_time),
      durationMinutes: num(s.duration_minutes),
    })),
    series: series.map((s) => ({
      id: String(s.id),
      slotId: str(s.academy_contract_slot_id),
      validFrom: day(s.valid_from)!,
      validTo: day(s.valid_to)!,
      status: String(s.status),
      total: num(s.total),
      upcoming: num(s.upcoming),
      cancelled: num(s.cancelled),
      held: num(s.held),
    })),
  };
}

/** Engine dry run (rolled back inside the function). */
export async function previewAllocation(actor: StaffActor, id: string, from: string, to: string) {
  const rows = await run(actor, sql`select * from app.preview_academy_allocation(${id}::uuid, ${from}::date, ${to}::date)`);
  return rows.map((r) => ({
    slotId: String(r.slot_id),
    start: iso(r.occurrence_start)!,
    end: iso(r.occurrence_end)!,
    ok: Boolean(r.ok),
    problem: str(r.problem),
  }));
}

// ----------------------------------------------- allocations (recurring page)
export interface AllocationRow {
  id: string;
  academy: AcademyRef;
  source: "contract" | "camp";
  sourceId: string;
  sourceLabel: string;
  resourceName: string;
  weekday: number;
  startTime: string;
  durationMinutes: number;
  validFrom: string;
  validTo: string;
  status: string;
  total: number;
  upcoming: number;
  cancelled: number;
}
export async function listAllocations(actor: StaffActor, f: { academyId?: string; status?: string } = {}) {
  const rows = await run(actor, sql`
    select rb.id, rb.weekday, to_char(rb.start_time, 'HH24:MI') as start_time, rb.duration_minutes, rb.valid_from, rb.valid_to,
           rb.status, r.name_en as resource_name, rb.academy_contract_id, rb.academy_camp_id,
           coalesce(k.reference, m.name) as source_label, ${ACADEMY_COLS},
           count(b.id) as total,
           count(b.id) filter (where lower(b.period) > now() and b.status in ('confirmed','held','pending_payment')) as upcoming,
           count(b.id) filter (where b.status = 'cancelled') as cancelled
      from app.recurring_bookings rb
      join app.facility_resources r on r.id = rb.resource_id
      left join app.academy_contracts k on k.id = rb.academy_contract_id
      left join app.academy_camps m on m.id = rb.academy_camp_id
      join app.academies a on a.id = coalesce(k.academy_id, m.academy_id)
      left join app.bookings b on b.recurring_booking_id = rb.id
     where rb.organization_id = ${actor.organization.organizationId}::uuid
       and (rb.academy_contract_id is not null or rb.academy_camp_id is not null)
       ${f.academyId ? sql`and a.id = ${f.academyId}::uuid` : sql``}
       ${f.status ? sql`and rb.status = ${f.status}` : sql``}
     group by rb.id, r.name_en, k.reference, m.name, a.id
     order by rb.status, lower(a.name_en), rb.weekday, rb.start_time
     limit 500`);
  return rows.map((r): AllocationRow => ({
    id: String(r.id),
    academy: academyRef(r),
    source: r.academy_contract_id ? "contract" : "camp",
    sourceId: String(r.academy_contract_id ?? r.academy_camp_id),
    sourceLabel: String(r.source_label),
    resourceName: String(r.resource_name),
    weekday: num(r.weekday),
    startTime: String(r.start_time),
    durationMinutes: num(r.duration_minutes),
    validFrom: day(r.valid_from)!,
    validTo: day(r.valid_to)!,
    status: String(r.status),
    total: num(r.total),
    upcoming: num(r.upcoming),
    cancelled: num(r.cancelled),
  }));
}

// -------------------------------------------------- sessions (schedules page)
export interface SessionRow {
  id: string;
  reference: string;
  status: string;
  start: string;
  end: string;
  resourceId: string;
  resourceName: string;
  academy: AcademyRef;
  source: "contract" | "camp";
  sourceLabel: string;
}
export async function listAcademySessions(
  actor: StaffActor,
  f: { from: BusinessDate; to: BusinessDate; academyId?: string; resourceId?: string },
) {
  const start = businessDayRange(f.from).start.toISOString();
  const end = businessDayRange(f.to).end.toISOString();
  const rows = await run(actor, sql`
    select b.id, b.reference, b.status, lower(b.period) as starts_at, upper(b.period) as ends_at, b.resource_id,
           r.name_en as resource_name, rb.academy_contract_id, coalesce(k.reference, 'Camp: ' || m.name) as source_label,
           ${ACADEMY_COLS}
      from app.bookings b
      join app.recurring_bookings rb on rb.id = b.recurring_booking_id
      join app.facility_resources r on r.id = b.resource_id
      left join app.academy_contracts k on k.id = rb.academy_contract_id
      left join app.academy_camps m on m.id = rb.academy_camp_id
      join app.academies a on a.id = coalesce(k.academy_id, m.academy_id)
     where b.organization_id = ${actor.organization.organizationId}::uuid
       and b.period && tstzrange(${start}::timestamptz, ${end}::timestamptz, '[)')
       and b.status <> 'expired'
       ${f.academyId ? sql`and a.id = ${f.academyId}::uuid` : sql``}
       ${f.resourceId ? sql`and b.resource_id = ${f.resourceId}::uuid` : sql``}
     order by lower(b.period), lower(a.name_en)
     limit 1000`);
  return rows.map((r): SessionRow => ({
    id: String(r.id),
    reference: String(r.reference),
    status: String(r.status),
    start: iso(r.starts_at)!,
    end: iso(r.ends_at)!,
    resourceId: String(r.resource_id),
    resourceName: String(r.resource_name),
    academy: academyRef(r),
    source: r.academy_contract_id ? "contract" : "camp",
    sourceLabel: String(r.source_label),
  }));
}

/** Advertised (consumer-facing, unverified) schedules — evidence only, never bookings. */
export async function listAdvertisedSchedules(actor: StaffActor) {
  const rows = await run(actor, sql`
    select ${ACADEMY_COLS}, a.advertised_weekdays, a.advertised_hours, a.advertised_age_min, a.advertised_age_max
      from app.academies a
     where a.organization_id = ${actor.organization.organizationId}::uuid and a.archived_at is null
       and (cardinality(a.advertised_weekdays) > 0 or a.advertised_hours is not null)
     order by lower(a.name_en)`);
  return rows.map((r) => ({
    academy: academyRef(r),
    weekdays: ((r.advertised_weekdays as number[] | null) ?? []).map(Number),
    hours: str(r.advertised_hours),
    ageMin: r.advertised_age_min == null ? null : num(r.advertised_age_min),
    ageMax: r.advertised_age_max == null ? null : num(r.advertised_age_max),
  }));
}

// ---------------------------------------------------------------------- camps
export interface CampRow {
  id: string;
  name: string;
  status: string;
  startsOn: string;
  endsOn: string;
  weekdays: number[];
  startTime: string;
  durationMinutes: number;
  resourceName: string;
  capacity: number | null;
  ageMin: number | null;
  ageMax: number | null;
  notes: string | null;
  statusReason: string | null;
  academy: AcademyRef;
  sessions: number;
  upcoming: number;
  cancelled: number;
}
export async function listCamps(actor: StaffActor) {
  const rows = await run(actor, sql`
    select m.*, to_char(m.start_time, 'HH24:MI') as start_hhmm, r.name_en as resource_name, ${ACADEMY_COLS},
           (select count(*) from app.bookings b join app.recurring_bookings rb on rb.id = b.recurring_booking_id
             where rb.academy_camp_id = m.id and b.status <> 'cancelled') as sessions,
           (select count(*) from app.bookings b join app.recurring_bookings rb on rb.id = b.recurring_booking_id
             where rb.academy_camp_id = m.id and lower(b.period) > now() and b.status in ('confirmed','held','pending_payment')) as upcoming,
           (select count(*) from app.bookings b join app.recurring_bookings rb on rb.id = b.recurring_booking_id
             where rb.academy_camp_id = m.id and b.status = 'cancelled') as cancelled
      from app.academy_camps m
      join app.academies a on a.id = m.academy_id
      join app.facility_resources r on r.id = m.resource_id
     where m.organization_id = ${actor.organization.organizationId}::uuid
     order by (m.status in ('cancelled','historical')), m.starts_on desc
     limit 300`);
  return rows.map((r): CampRow => ({
    id: String(r.id),
    name: String(r.name),
    status: String(r.status),
    startsOn: day(r.starts_on)!,
    endsOn: day(r.ends_on)!,
    weekdays: ((r.weekdays as number[] | null) ?? []).map(Number),
    startTime: String(r.start_hhmm),
    durationMinutes: num(r.duration_minutes),
    resourceName: String(r.resource_name),
    capacity: r.capacity == null ? null : num(r.capacity),
    ageMin: r.age_min == null ? null : num(r.age_min),
    ageMax: r.age_max == null ? null : num(r.age_max),
    notes: str(r.notes),
    statusReason: str(r.status_reason),
    academy: academyRef(r),
    sessions: num(r.sessions),
    upcoming: num(r.upcoming),
    cancelled: num(r.cancelled),
  }));
}

// --------------------------------------------------- coaches & representatives
export interface PersonRow {
  id: string;
  fullName: string;
  role: string;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
  active: boolean;
  academy: AcademyRef;
}
export async function listPeople(actor: StaffActor, f: { role?: string; state: "active" | "inactive"; q?: string }) {
  const like = f.q ? `%${f.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null;
  const rows = await run(actor, sql`
    select c.id, c.full_name, c.role, c.email, c.phone, c.is_primary, c.archived_at, ${ACADEMY_COLS}
      from app.academy_contacts c join app.academies a on a.id = c.academy_id
     where c.organization_id = ${actor.organization.organizationId}::uuid and a.archived_at is null
       and c.role in ('coach','representative','manager','owner')
       and ${f.state === "active" ? sql`c.archived_at is null` : sql`c.archived_at is not null`}
       ${f.role ? sql`and c.role = ${f.role}` : sql``}
       ${like ? sql`and (c.full_name ilike ${like} or a.name_en ilike ${like})` : sql``}
     order by lower(a.name_en), c.role, c.full_name
     limit 500`);
  return rows.map((r): PersonRow => ({
    id: String(r.id),
    fullName: String(r.full_name),
    role: String(r.role),
    email: str(r.email),
    phone: str(r.phone),
    isPrimary: Boolean(r.is_primary),
    active: r.archived_at == null,
    academy: academyRef(r),
  }));
}

// ---------------------------------------------------------------- performance
export interface PerformanceRow {
  academy: AcademyRef;
  activeContracts: number;
  sessions: number;
  held: number;
  upcoming: number;
  cancelled: number;
  noShow: number;
  bookedMinutes: number;
  /** Contract per-session rate × sessions in range, when the rate is recorded (terms, not revenue). */
  contractedValueMinor: string | null;
  currency: string;
  nextRenewal: string | null;
}
/**
 * Per-academy operations for [from, to]: counts sessions (one per booking, so a full-dome session is counted once,
 * not per pitch), booked hours excluding cancellations, attendance outcomes from booking status.
 */
export async function academyPerformance(actor: StaffActor, from: BusinessDate, to: BusinessDate) {
  const start = businessDayRange(from).start.toISOString();
  const end = businessDayRange(to).end.toISOString();
  const rows = await run(actor, sql`
    with s as (
      select coalesce(k.academy_id, m.academy_id) as academy_id, b.status, b.period, k.id as contract_id,
             k.billing_basis, k.rate_minor, k.currency
        from app.bookings b
        join app.recurring_bookings rb on rb.id = b.recurring_booking_id
        left join app.academy_contracts k on k.id = rb.academy_contract_id
        left join app.academy_camps m on m.id = rb.academy_camp_id
       where b.organization_id = ${actor.organization.organizationId}::uuid
         and (rb.academy_contract_id is not null or rb.academy_camp_id is not null)
         and lower(b.period) >= ${start}::timestamptz and lower(b.period) < ${end}::timestamptz
         and b.status <> 'expired'
    )
    select ${ACADEMY_COLS},
           (select count(*) from app.academy_contracts k where k.academy_id = a.id and k.status = 'active') as active_contracts,
           count(s.academy_id) filter (where s.status <> 'cancelled') as sessions,
           count(s.academy_id) filter (where s.status in ('checked_in','completed')) as held,
           count(s.academy_id) filter (where s.status in ('confirmed','held','pending_payment') and lower(s.period) > now()) as upcoming,
           count(s.academy_id) filter (where s.status = 'cancelled') as cancelled,
           count(s.academy_id) filter (where s.status = 'no_show') as no_show,
           coalesce(sum(extract(epoch from upper(s.period) - lower(s.period)) / 60) filter (where s.status <> 'cancelled'), 0)::int as booked_minutes,
           case when count(s.academy_id) filter (where s.status <> 'cancelled' and s.contract_id is not null
                                                  and (s.billing_basis <> 'per_session' or s.rate_minor is null)) > 0 then null
                else (sum(s.rate_minor) filter (where s.status <> 'cancelled' and s.billing_basis = 'per_session'))::text end
             as contracted_value_minor,
           (select min(k.ends_on) from app.academy_contracts k where k.academy_id = a.id and k.status = 'active'
              and k.ends_on >= current_date) as next_renewal
      from app.academies a left join s on s.academy_id = a.id
     where a.organization_id = ${actor.organization.organizationId}::uuid and a.archived_at is null
     group by a.id
     order by count(s.academy_id) filter (where s.status <> 'cancelled') desc, lower(a.name_en)`);
  return rows.map((r): PerformanceRow => ({
    academy: academyRef(r),
    activeContracts: num(r.active_contracts),
    sessions: num(r.sessions),
    held: num(r.held),
    upcoming: num(r.upcoming),
    cancelled: num(r.cancelled),
    noShow: num(r.no_show),
    bookedMinutes: num(r.booked_minutes),
    contractedValueMinor: str(r.contracted_value_minor),
    currency: "AED",
    nextRenewal: day(r.next_renewal),
  }));
}
