import "server-only";
import { sql } from "drizzle-orm";
import type { StaffActor } from "@/lib/auth/actor";
import { businessDayRange, parseBusinessDate } from "@/lib/dates";
import { BOOKING_SELECT, getBooking, run, toDto, type BookingDto } from "./service";

/**
 * Read models for the operations pages: reservations, maintenance blocks, recurring series and reception.
 * Reads only — every write goes through the canonical SQL functions (CLAUDE.md "Booking writes").
 */
const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const org = (actor: StaffActor) => sql`b.organization_id = ${actor.organization.organizationId}::uuid`;

export interface ReservationFilters {
  from: string;
  to: string;
  q?: string;
  status?: string;
  kind?: string;
  resourceId?: string;
}

/** Customer-facing reservations (maintenance blocks are excluded; they have their own page). */
export async function listReservations(actor: StaffActor, f: ReservationFilters): Promise<BookingDto[]> {
  const from = businessDayRange(parseBusinessDate(f.from)).start;
  const to = businessDayRange(parseBusinessDate(f.to)).end;
  const rows = await run(
    actor,
    sql`${BOOKING_SELECT}
        where ${org(actor)} and b.kind <> 'maintenance'
          and b.period && tstzrange(${from.toISOString()}::timestamptz, ${to.toISOString()}::timestamptz, '[)')
          ${f.status ? sql`and b.status = ${f.status}` : sql``}
          ${f.kind ? sql`and b.kind = ${f.kind}` : sql``}
          ${f.resourceId ? sql`and b.resource_id = ${f.resourceId}::uuid` : sql``}
          ${f.q ? sql`and (b.reference ilike ${like(f.q)} or b.contact_name ilike ${like(f.q)} or b.contact_phone ilike ${like(f.q)})` : sql``}
        order by lower(b.period) desc, b.reference
        limit 200`,
  );
  return rows.map(toDto);
}

export interface ReservationDetail {
  booking: BookingDto;
  notes: string | null;
  cancellationReason: string | null;
  items: { description: string; totalMinor: string; currency: string }[];
  history: { from: string | null; to: string; at: string; reason: string | null }[];
}

export async function getReservationDetail(actor: StaffActor, id: string): Promise<ReservationDetail | null> {
  const booking = await getBooking(actor, id);
  if (!booking) return null;
  const orgId = actor.organization.organizationId;
  const [extra] = await run(actor, sql`select notes, cancellation_reason from app.bookings where id = ${id}::uuid and organization_id = ${orgId}::uuid`);
  const items = await run(
    actor,
    sql`select description, total_minor::text as total_minor, currency from app.booking_items
         where booking_id = ${id}::uuid and organization_id = ${orgId}::uuid order by slot_start nulls last, id`,
  );
  const history = await run(
    actor,
    sql`select from_status, to_status, changed_at, reason from app.booking_status_history
         where booking_id = ${id}::uuid and organization_id = ${orgId}::uuid order by id`,
  );
  return {
    booking,
    notes: (extra?.notes as string | null) ?? null,
    cancellationReason: (extra?.cancellation_reason as string | null) ?? null,
    items: items.map((r) => ({ description: String(r.description), totalMinor: String(r.total_minor), currency: String(r.currency) })),
    history: history.map((r) => ({
      from: (r.from_status as string | null) ?? null,
      to: String(r.to_status),
      at: new Date(String(r.changed_at)).toISOString(),
      reason: (r.reason as string | null) ?? null,
    })),
  };
}

export type BlockDto = BookingDto & { reason: string | null };

/** Maintenance blocks that have not ended yet, plus anything ended or released in the last 7 days. */
export async function listBlocks(actor: StaffActor): Promise<BlockDto[]> {
  const rows = await run(
    actor,
    sql`select x.*, bk.notes as reason
          from (${BOOKING_SELECT} where ${org(actor)} and b.kind = 'maintenance') x
          join app.bookings bk on bk.id = x.id
         where x.ends_at >= now() - interval '7 days'
         order by x.starts_at
         limit 200`,
  );
  return rows.map((r) => ({ ...toDto(r), reason: (r.reason as string | null) ?? null }));
}

/**
 * Active, non-maintenance bookings that would collide with a block on this resource. Uses the physical allocations,
 * so a Full Dome block surfaces the indoor-pitch bookings it covers and vice versa (D-002).
 */
export async function blockConflicts(actor: StaffActor, resourceId: string, start: string, end: string): Promise<BookingDto[]> {
  const rows = await run(
    actor,
    sql`${BOOKING_SELECT}
        where ${org(actor)} and b.kind <> 'maintenance'
          and b.status in ('held','pending_payment','confirmed','checked_in')
          and exists (
            select 1 from app.booking_resource_allocations a
              join app.facility_resource_mappings m on m.physical_unit_id = a.physical_unit_id
             where m.resource_id = ${resourceId}::uuid and a.booking_id = b.id and a.active
               and a.period && tstzrange(${start}::timestamptz, ${end}::timestamptz, '[)'))
        order by lower(b.period), r.code
        limit 100`,
  );
  return rows.map(toDto);
}
