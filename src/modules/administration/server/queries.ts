import "server-only";
import { sql } from "drizzle-orm";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";

type Row = Record<string, unknown>;
const run = (actor: StaffActor, q: ReturnType<typeof sql>) =>
  asCurrentUser(actor.claims, async (tx) => (await tx.execute(q)) as unknown as Row[]);

export interface RoleMatrix {
  roles: { id: string; key: string; nameEn: string; nameAr: string; isStaff: boolean; members: number; grants: string[] }[];
  permissions: { key: string; module: string; descEn: string; descAr: string; sensitive: boolean }[];
}

/** System role templates with their permission grants (read-only: roles are immutable templates, D-035). */
export async function getRoleMatrix(actor: StaffActor): Promise<RoleMatrix> {
  const orgId = actor.organization.organizationId;
  const roles = await run(
    actor,
    sql`select r.id, r.key, r.name_en, r.name_ar, r.is_staff,
               coalesce((select array_agg(rp.permission_key order by rp.permission_key) from app.role_permissions rp where rp.role_id = r.id), '{}') as grants,
               (select count(*)::int from app.organization_members m where m.role_id = r.id and m.organization_id = ${orgId}::uuid and m.status = 'active') as members
          from app.roles r
         where r.organization_id is null or r.organization_id = ${orgId}::uuid
         order by r.is_staff desc, r.key`,
  );
  const perms = await run(actor, sql`select key, module, description_en, description_ar, is_sensitive from app.permissions order by module, key`);
  return {
    roles: roles.map((r) => ({
      id: String(r.id), key: String(r.key), nameEn: String(r.name_en), nameAr: String(r.name_ar),
      isStaff: Boolean(r.is_staff), members: Number(r.members), grants: (r.grants as string[]) ?? [],
    })),
    permissions: perms.map((p) => ({
      key: String(p.key), module: String(p.module), descEn: String(p.description_en), descAr: String(p.description_ar), sensitive: Boolean(p.is_sensitive),
    })),
  };
}

export interface OrgSettings {
  bookingSlotMinutes: number;
  holdTtlSeconds: number;
  localeDefault: "en" | "ar";
  vatRegistered: boolean;
  invoicePrefix: string;
  receiptPrefix: string;
  legalName: string;
  timezone: string;
  currency: string;
  trn: string | null;
}

export async function getOrgSettings(actor: StaffActor): Promise<OrgSettings | null> {
  const orgId = actor.organization.organizationId;
  const [r] = await run(
    actor,
    sql`select s.booking_slot_minutes, s.hold_ttl_seconds, s.locale_default, s.vat_registered, s.invoice_prefix, s.receipt_prefix,
               o.legal_name, o.timezone, o.default_currency, o.trn
          from app.organization_settings s join app.organizations o on o.id = s.organization_id
         where s.organization_id = ${orgId}::uuid`,
  );
  if (!r) return null;
  return {
    bookingSlotMinutes: Number(r.booking_slot_minutes), holdTtlSeconds: Number(r.hold_ttl_seconds),
    localeDefault: r.locale_default === "ar" ? "ar" : "en", vatRegistered: Boolean(r.vat_registered),
    invoicePrefix: String(r.invoice_prefix), receiptPrefix: String(r.receipt_prefix), legalName: String(r.legal_name),
    timezone: String(r.timezone), currency: String(r.default_currency), trn: (r.trn as string | null) ?? null,
  };
}

export interface FacilityReportRow {
  code: string;
  nameEn: string;
  nameAr: string;
  bookings: number;
  checkedIn: number;
  noShow: number;
  cancelled: number;
  bookedMinor: string;
}

/**
 * Booked value by facility (Σ price_total_minor of confirmed / checked-in / completed bookings starting in the period).
 * Agreed price only — NOT collected payments or recognised revenue (Phase 04). Maintenance blocks are excluded.
 */
export async function facilityReport(actor: StaffActor, fromIso: string, toIso: string): Promise<FacilityReportRow[]> {
  const orgId = actor.organization.organizationId;
  const rows = await run(
    actor,
    sql`select r.code, r.name_en, r.name_ar,
               count(b.id) filter (where b.status in ('confirmed','checked_in','completed'))::int as bookings,
               count(b.id) filter (where b.status in ('checked_in','completed'))::int as checked_in,
               count(b.id) filter (where b.status = 'no_show')::int as no_show,
               count(b.id) filter (where b.status = 'cancelled')::int as cancelled,
               coalesce(sum(b.price_total_minor) filter (where b.status in ('confirmed','checked_in','completed')), 0)::text as booked
          from app.facility_resources r
          left join app.bookings b on b.resource_id = r.id and b.kind <> 'maintenance'
               and lower(b.period) >= ${fromIso}::timestamptz and lower(b.period) < ${toIso}::timestamptz
         where r.organization_id = ${orgId}::uuid
         group by r.id order by r.code`,
  );
  return rows.map((r) => ({
    code: String(r.code), nameEn: String(r.name_en), nameAr: String(r.name_ar), bookings: Number(r.bookings),
    checkedIn: Number(r.checked_in), noShow: Number(r.no_show), cancelled: Number(r.cancelled), bookedMinor: String(r.booked),
  }));
}

/** D-064: customer portal settings (defaults when never saved). */
export async function getPortalSettings(actor: StaffActor) {
  const rows = (await asCurrentUser(actor.claims, (tx) => tx.execute(sql`select enabled, booking_days, max_active, cancel_hours, welcome_en, welcome_ar, online_payment,
      (select count(*)::int from app.facility_resources r where r.organization_id = ${actor.organization.organizationId}::uuid and r.is_online_bookable and r.status = 'active') as online_resources,
      (select count(*)::int from app.customers c where c.organization_id = ${actor.organization.organizationId}::uuid and c.user_id is not null) as accounts
    from (select 1) x left join app.portal_settings s on s.organization_id = ${actor.organization.organizationId}::uuid`))) as unknown as Record<string, unknown>[];
  const r = rows[0] ?? {};
  return { enabled: Boolean(r.enabled), bookingDays: Number(r.booking_days ?? 14), maxActive: Number(r.max_active ?? 3), cancelHours: Number(r.cancel_hours ?? 24),
    welcomeEn: (r.welcome_en as string | null) ?? "", welcomeAr: (r.welcome_ar as string | null) ?? "", onlinePayment: String(r.online_payment ?? "off"), onlineResources: Number(r.online_resources ?? 0), accounts: Number(r.accounts ?? 0) };
}

export async function listResourcesForPortal(actor: StaffActor) {
  const rows = (await asCurrentUser(actor.claims, (tx) => tx.execute(sql`select r.id, r.code, r.name_en, r.name_ar, r.is_online_bookable, r.status
      from app.facility_resources r join app.facilities f on f.id = r.facility_id
     where r.organization_id = ${actor.organization.organizationId}::uuid and f.archived_at is null
     order by f.display_order, r.code`))) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({ id: String(r.id), code: String(r.code), nameEn: String(r.name_en), nameAr: String(r.name_ar), online: Boolean(r.is_online_bookable), active: r.status === "active" }));
}
