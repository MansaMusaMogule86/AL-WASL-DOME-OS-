/**
 * Booking calendar (implementation module 01) — pure grid logic, unit-tested.
 * The engine (migration 0800) stays the authority: these helpers only shape what
 * `get_availability` and the bookings list already say, and never decide availability.
 */

export type SlotStatus = "available" | "booked" | "closed" | "past" | "unavailable";

export interface CalendarSlot {
  start: string;
  end: string;
  status: SlotStatus;
  price: { amountMinor: string; currency: string } | null;
}

export interface CalendarResource {
  id: string;
  code: string;
  units: string[];
  slotMinutes: number;
  minDurationMinutes: number;
  maxDurationMinutes: number;
}

export interface CalendarBooking {
  id: string;
  status: string;
  start: string;
  end: string;
  holdExpiresAt: string | null;
  resource: { id: string };
}

const ms = (iso: string) => Date.parse(iso);

/** Does this booking occupy its time right now? Expired holds and cancellations do not (BOOKING_ENGINE.md §3). */
export function occupiesTime(b: Pick<CalendarBooking, "status" | "holdExpiresAt">, now: number): boolean {
  if (b.status === "cancelled" || b.status === "expired") return false;
  if (b.status === "held" || b.status === "pending_payment") return b.holdExpiresAt != null && ms(b.holdExpiresAt) > now;
  return true;
}

const overlaps = (b: CalendarBooking, start: number, end: number) => ms(b.start) < end && ms(b.end) > start;

/** A booking on THIS resource overlapping the period. */
export function ownBookingAt<B extends CalendarBooking>(resource: CalendarResource, start: string, end: string, bookings: readonly B[], now: number): B | null {
  const s = ms(start), e = ms(end);
  return bookings.find((b) => b.resource.id === resource.id && occupiesTime(b, now) && overlaps(b, s, e)) ?? null;
}

/**
 * A booking on ANOTHER resource that shares a physical unit (e.g. Pitch 1 blocks the Full Dome and
 * vice versa) — explains a "booked" slot that has no booking of its own.
 */
export function blockingBookingAt<B extends CalendarBooking>(
  resource: CalendarResource,
  start: string,
  end: string,
  bookings: readonly B[],
  resourcesById: ReadonlyMap<string, CalendarResource>,
  now: number,
) {
  const s = ms(start), e = ms(end);
  const mine = new Set(resource.units);
  return (
    bookings.find((b) => {
      if (b.resource.id === resource.id || !occupiesTime(b, now) || !overlaps(b, s, e)) return false;
      return (resourcesById.get(b.resource.id)?.units ?? []).some((u) => mine.has(u));
    }) ?? null
  );
}

/**
 * Durations a receptionist may pick from `start`: slot multiples within the resource's min/max
 * where every covered slot is currently available. Advisory only — the server re-checks.
 */
export function durationOptions(resource: CalendarResource, start: string, slots: readonly CalendarSlot[]): number[] {
  const byStart = new Map(slots.map((s) => [ms(s.start), s]));
  const out: number[] = [];
  const step = resource.slotMinutes * 60_000;
  let t = ms(start);
  for (let minutes = resource.slotMinutes; minutes <= resource.maxDurationMinutes; minutes += resource.slotMinutes) {
    if (byStart.get(t)?.status !== "available") break;
    t += step;
    if (minutes >= resource.minDurationMinutes) out.push(minutes);
  }
  return out;
}

/** Row step for the grid: the smallest slot length among the shown resources (30/60 mixed → 30). */
export function rowMinutes(resources: readonly Pick<CalendarResource, "slotMinutes">[]): number {
  return resources.length ? Math.min(...resources.map((r) => r.slotMinutes)) : 30;
}

/** Minutes from the start of a business day (epoch ms of its local midnight); > 1440 for overnight slots. */
export const offsetMinutes = (dayStart: number, iso: string | number) =>
  ((typeof iso === "number" ? iso : ms(iso)) - dayStart) / 60_000;

/**
 * Row offsets (minutes from business-day start) covering every column's slots at `stepMinutes`.
 * Offsets, not instants, so week-view columns (different dates) share the same time rows.
 */
export function timeRows(columns: readonly { dayStart: number; slots: readonly CalendarSlot[] }[], stepMinutes: number): number[] {
  let first = Infinity, last = -Infinity;
  for (const c of columns) for (const s of c.slots) {
    first = Math.min(first, offsetMinutes(c.dayStart, s.start));
    last = Math.max(last, offsetMinutes(c.dayStart, s.end));
  }
  if (!Number.isFinite(first)) return [];
  const rows: number[] = [];
  for (let t = first; t < last; t += stepMinutes) rows.push(t);
  return rows;
}

/** Row index containing `offset` and the fraction through it; null when outside the grid. */
export function rowPosition(rows: readonly number[], stepMinutes: number, offset: number) {
  if (!rows.length) return null;
  const i = Math.floor((offset - rows[0]!) / stepMinutes);
  if (i < 0 || i >= rows.length) return null;
  return { index: i, fraction: (offset - rows[i]!) / stepMinutes };
}

/** API problem code → translation key under `calendar.errors` (never show raw server text). */
export const ERROR_KEYS: Record<string, string> = {
  SLOT_UNAVAILABLE: "slotUnavailable",
  MISALIGNED_SLOT: "misaligned",
  OUTSIDE_OPERATING_HOURS: "outsideHours",
  CLOSED: "closed",
  IN_PAST: "inPast",
  INVALID_DURATION: "invalidDuration",
  RESOURCE_UNAVAILABLE: "resourceUnavailable",
  NO_PRICE: "noPrice",
  INVALID_TRANSITION: "invalidTransition",
  REASON_REQUIRED: "reasonRequired",
  FORBIDDEN: "forbidden",
  VALIDATION_FAILED: "validation",
};
export const errorKey = (code: string | undefined) => (code && ERROR_KEYS[code]) || "generic";
