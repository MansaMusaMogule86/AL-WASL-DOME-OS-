import "server-only";
import { sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";
import { addDays, businessDayRange, parseBusinessDate } from "@/lib/dates";
import { isRetryable } from "../errors";
import type {
  availabilityQuery,
  createBlockBody,
  createBookingBody,
  listBookingsQuery,
  recurringBody,
} from "../schemas";

type Row = Record<string, unknown>;

/** Run SQL as the current user (RLS); retry once on serialization failure / deadlock. */
export async function run<T extends Row = Row>(actor: StaffActor, query: SQL, reason?: string): Promise<T[]> {
  const exec = () => asCurrentUser(actor.claims, async (tx) => (await tx.execute(query)) as unknown as T[], reason);
  try {
    return await exec();
  } catch (e) {
    if (isRetryable(e)) return exec();
    throw e;
  }
}

const iso = (v: unknown) => (v == null ? null : new Date(String(v)).toISOString());

export interface BookingDto {
  id: string;
  reference: string;
  kind: string;
  status: string;
  resource: { id: string; code: string; nameEn: string; nameAr: string };
  start: string;
  end: string;
  holdExpiresAt: string | null;
  channel: string;
  contactName: string | null;
  contactPhone: string | null;
  price: { amountMinor: string; currency: string };
  recurringBookingId: string | null;
  movedFromBookingId: string | null;
  isDemo: boolean;
  createdAt: string;
}

export function toDto(r: Row): BookingDto {
  return {
    id: String(r.id),
    reference: String(r.reference),
    kind: String(r.kind),
    status: String(r.status),
    resource: {
      id: String(r.resource_id),
      code: String(r.resource_code),
      nameEn: String(r.resource_name_en),
      nameAr: String(r.resource_name_ar),
    },
    start: iso(r.starts_at)!,
    end: iso(r.ends_at)!,
    holdExpiresAt: iso(r.hold_expires_at),
    channel: String(r.channel),
    contactName: (r.contact_name as string | null) ?? null,
    contactPhone: (r.contact_phone as string | null) ?? null,
    price: { amountMinor: String(r.price_total_minor), currency: String(r.currency) },
    recurringBookingId: (r.recurring_booking_id as string | null) ?? null,
    movedFromBookingId: (r.moved_from_booking_id as string | null) ?? null,
    isDemo: Boolean(r.is_demo),
    createdAt: iso(r.created_at)!,
  };
}

export const BOOKING_SELECT = sql`
  select b.id, b.reference, b.kind, b.status, b.resource_id, r.code as resource_code,
         r.name_en as resource_name_en, r.name_ar as resource_name_ar,
         lower(b.period) as starts_at, upper(b.period) as ends_at, b.hold_expires_at, b.channel,
         b.contact_name, b.contact_phone, b.price_total_minor::text as price_total_minor, b.currency,
         b.recurring_booking_id, b.moved_from_booking_id, b.is_demo, b.created_at
    from app.bookings b join app.facility_resources r on r.id = b.resource_id`;

export async function getBooking(actor: StaffActor, id: string): Promise<BookingDto | null> {
  const rows = await run(
    actor,
    sql`${BOOKING_SELECT} where b.id = ${id}::uuid and b.organization_id = ${actor.organization.organizationId}::uuid`,
  );
  return rows[0] ? toDto(rows[0]) : null;
}

export async function listBookings(actor: StaffActor, q: z.infer<typeof listBookingsQuery>) {
  const from = businessDayRange(parseBusinessDate(q.from)).start;
  const to = businessDayRange(addDays(parseBusinessDate(q.to), 0)).end;
  const rows = await run(
    actor,
    sql`${BOOKING_SELECT}
        where b.organization_id = ${actor.organization.organizationId}::uuid
          and b.period && tstzrange(${from.toISOString()}::timestamptz, ${to.toISOString()}::timestamptz, '[)')
          ${q.resourceId ? sql`and b.resource_id = ${q.resourceId}::uuid` : sql``}
          ${q.status ? sql`and b.status = ${q.status}` : sql``}
        order by lower(b.period), r.code
        limit 1000`,
  );
  return rows.map(toDto);
}

export async function listResources(actor: StaffActor) {
  const rows = await run(
    actor,
    sql`select r.id, r.code, r.name_en, r.name_ar, r.slot_minutes, r.min_duration_minutes, r.max_duration_minutes,
               r.buffer_minutes, r.capacity_players, r.status, r.is_online_bookable, r.is_demo,
               f.id as facility_id, f.name_en as facility_name_en, f.name_ar as facility_name_ar, f.category,
               coalesce(array_agg(u.code order by u.code) filter (where u.id is not null), '{}') as unit_codes
          from app.facility_resources r
          join app.facilities f on f.id = r.facility_id
          left join app.facility_resource_mappings m on m.resource_id = r.id
          left join app.physical_units u on u.id = m.physical_unit_id
         where r.organization_id = ${actor.organization.organizationId}::uuid and f.archived_at is null
         group by r.id, f.id
         order by f.display_order, f.name_en, r.code`,
  );
  return rows.map((r) => ({
    id: String(r.id),
    code: String(r.code),
    nameEn: String(r.name_en),
    nameAr: String(r.name_ar),
    facility: { id: String(r.facility_id), nameEn: String(r.facility_name_en), nameAr: String(r.facility_name_ar), category: String(r.category) },
    units: r.unit_codes as string[],
    slotMinutes: Number(r.slot_minutes),
    minDurationMinutes: Number(r.min_duration_minutes),
    maxDurationMinutes: Number(r.max_duration_minutes),
    bufferMinutes: Number(r.buffer_minutes),
    capacityPlayers: r.capacity_players == null ? null : Number(r.capacity_players),
    status: String(r.status),
    isOnlineBookable: Boolean(r.is_online_bookable),
    isDemo: Boolean(r.is_demo),
  }));
}

export async function getAvailability(actor: StaffActor, q: z.infer<typeof availabilityQuery>) {
  const rows = await run(
    actor,
    sql`select slot_start, slot_end, status, price_minor::text as price_minor, currency
          from app.get_availability(${q.resourceId}::uuid, ${q.date}::date, ${q.channel})`,
  );
  return rows.map((r) => ({
    start: iso(r.slot_start)!,
    end: iso(r.slot_end)!,
    status: String(r.status) as "available" | "booked" | "closed" | "past" | "unavailable",
    price: r.price_minor == null ? null : { amountMinor: String(r.price_minor), currency: String(r.currency) },
  }));
}

export async function createBooking(actor: StaffActor, b: z.infer<typeof createBookingBody>, idempotencyKey: string) {
  const [row] = await run<{ id: string }>(
    actor,
    sql`select app.create_booking(${b.resourceId}::uuid, ${b.start}::timestamptz, ${b.end}::timestamptz, ${b.kind},
                                  ${b.channel}, ${b.holdMinutes ?? null}::int, ${idempotencyKey}, ${b.contactName ?? null},
                                  ${b.contactPhone ?? null}, ${b.notes ?? null}, ${b.reason ?? null}) as id`,
  );
  return (await getBooking(actor, row!.id))!;
}

export async function createBlock(actor: StaffActor, b: z.infer<typeof createBlockBody>, idempotencyKey: string) {
  const [row] = await run<{ id: string }>(
    actor,
    sql`select app.create_booking(${b.resourceId}::uuid, ${b.start}::timestamptz, ${b.end}::timestamptz, 'maintenance',
                                  'reception', null::int, ${idempotencyKey}, null, null, ${b.reason}, ${b.reason}) as id`,
  );
  return (await getBooking(actor, row!.id))!;
}

export async function transitionBooking(actor: StaffActor, id: string, to: string, reason?: string) {
  await run(actor, sql`select app.transition_booking(${id}::uuid, ${to}, ${reason ?? null})`);
  return getBooking(actor, id);
}

export async function moveBooking(actor: StaffActor, id: string, start: string, end: string, reason: string) {
  const [row] = await run<{ id: string }>(
    actor,
    sql`select app.move_booking(${id}::uuid, ${start}::timestamptz, ${end}::timestamptz, ${reason}) as id`,
  );
  return getBooking(actor, row!.id);
}

export async function confirmLatePayment(actor: StaffActor, id: string, reason: string) {
  const [row] = await run<{ outcome: string }>(
    actor,
    sql`select app.confirm_late_payment(${id}::uuid, ${reason}) as outcome`,
  );
  return { outcome: row!.outcome as "confirmed" | "slot_unavailable", booking: await getBooking(actor, id) };
}

export async function previewRecurring(actor: StaffActor, b: z.infer<typeof recurringBody>) {
  const rows = await run(
    actor,
    sql`select * from app.preview_recurring(${b.resourceId}::uuid, ${b.weekday}, ${b.startTime}::time, ${b.durationMinutes},
                                            ${b.from}::date, ${b.to}::date, ${b.intervalWeeks}, ${b.kind})`,
  );
  return rows.map((r) => ({
    start: iso(r.occurrence_start)!,
    end: iso(r.occurrence_end)!,
    ok: Boolean(r.ok),
    problem: (r.problem as string | null) ?? null,
  }));
}

export async function createRecurring(actor: StaffActor, b: z.infer<typeof recurringBody>) {
  const [row] = await run(
    actor,
    sql`select * from app.create_recurring(${b.resourceId}::uuid, ${b.weekday}, ${b.startTime}::time, ${b.durationMinutes},
                                           ${b.from}::date, ${b.to}::date, ${b.intervalWeeks}, ${b.kind},
                                           ${b.contactName ?? null}, ${b.contactPhone ?? null}, ${b.notes ?? null},
                                           ${b.skipConflicts})`,
  );
  return { seriesId: String(row!.series_id), created: Number(row!.created), skipped: Number(row!.skipped) };
}

export async function cancelRecurringSeries(actor: StaffActor, id: string, reason: string) {
  const [row] = await run<{ n: number }>(actor, sql`select app.cancel_recurring_series(${id}::uuid, ${reason}) as n`);
  return Number(row!.n);
}
