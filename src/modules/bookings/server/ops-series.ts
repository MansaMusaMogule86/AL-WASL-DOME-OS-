import "server-only";
import { sql } from "drizzle-orm";
import type { StaffActor } from "@/lib/auth/actor";
import { businessDayRange, parseBusinessDate } from "@/lib/dates";
import { BOOKING_SELECT, run, toDto, type BookingDto } from "./service";

/** Read models for recurring series and the reception desk (reads only; writes use the SQL functions). */

export interface RecurringSeries {
  id: string;
  kind: string;
  weekday: number;
  startTime: string;
  durationMinutes: number;
  intervalWeeks: number;
  validFrom: string;
  validTo: string;
  status: string;
  contactName: string | null;
  resource: { code: string; nameEn: string; nameAr: string };
  upcoming: number;
  total: number;
}

export async function listRecurringSeries(actor: StaffActor): Promise<RecurringSeries[]> {
  const rows = await run(
    actor,
    sql`select rb.id, rb.kind, rb.weekday, to_char(rb.start_time, 'HH24:MI') as start_time, rb.duration_minutes, rb.interval_weeks,
               rb.valid_from::text as valid_from, rb.valid_to::text as valid_to, rb.status, rb.contact_name,
               r.code, r.name_en, r.name_ar,
               count(b.id) filter (where b.status in ('held','pending_payment','confirmed','checked_in','completed','no_show'))::int as total,
               count(b.id) filter (where b.status in ('held','pending_payment','confirmed') and lower(b.period) > now())::int as upcoming
          from app.recurring_bookings rb
          join app.facility_resources r on r.id = rb.resource_id
          left join app.bookings b on b.recurring_booking_id = rb.id
         where rb.organization_id = ${actor.organization.organizationId}::uuid
         group by rb.id, r.id
         order by rb.valid_from desc, rb.created_at desc
         limit 100`,
  );
  return rows.map((r) => ({
    id: String(r.id),
    kind: String(r.kind),
    weekday: Number(r.weekday),
    startTime: String(r.start_time),
    durationMinutes: Number(r.duration_minutes),
    intervalWeeks: Number(r.interval_weeks),
    validFrom: String(r.valid_from),
    validTo: String(r.valid_to),
    status: String(r.status),
    contactName: (r.contact_name as string | null) ?? null,
    resource: { code: String(r.code), nameEn: String(r.name_en), nameAr: String(r.name_ar) },
    upcoming: Number(r.upcoming),
    total: Number(r.total),
  }));
}

/** Server clock for the reception desk's "late" split (kept out of render so pages stay pure). */
export const serverNowMs = () => Date.now();

/** Every non-maintenance booking touching one business day, for the reception desk. */
export async function listDay(actor: StaffActor, date: string): Promise<BookingDto[]> {
  const range = businessDayRange(parseBusinessDate(date));
  const rows = await run(
    actor,
    sql`${BOOKING_SELECT}
        where b.organization_id = ${actor.organization.organizationId}::uuid and b.kind <> 'maintenance'
          and b.status in ('held','pending_payment','confirmed','checked_in','completed','no_show')
          and b.period && tstzrange(${range.start.toISOString()}::timestamptz, ${range.end.toISOString()}::timestamptz, '[)')
        order by lower(b.period), r.code
        limit 500`,
  );
  return rows.map(toDto);
}
