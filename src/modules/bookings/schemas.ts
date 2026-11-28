/** Request schemas for /api/v1 booking endpoints (also used to build the OpenAPI document). */
import { z } from "zod";

const instant = z.iso.datetime({ offset: true }).describe("ISO 8601 instant, e.g. 2026-12-01T14:00:00Z");
const businessDate = z.iso.date().describe("Business date in the venue time zone (YYYY-MM-DD)");
const reason = z.string().trim().min(3).max(500);
const phone = z.string().regex(/^\+[1-9][0-9]{6,14}$/).describe("E.164 phone number");

export const BOOKING_KINDS = ["customer", "academy", "event", "game", "internal", "external_channel"] as const;
export const BOOKING_CHANNELS = ["reception", "online", "phone", "partner", "playo", "api"] as const;

export const idempotencyKeyHeader = z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/);

export const availabilityQuery = z.object({
  resourceId: z.uuid(),
  date: businessDate,
  channel: z.enum(["reception", "online"]).default("reception"),
});

export const listBookingsQuery = z
  .object({
    from: businessDate,
    to: businessDate,
    resourceId: z.uuid().optional(),
    status: z
      .enum(["held", "pending_payment", "confirmed", "checked_in", "completed", "cancelled", "no_show", "expired"])
      .optional(),
  })
  .refine((q) => q.to >= q.from, { path: ["to"], message: "to must not be before from" })
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 <= 31, {
    path: ["to"],
    message: "range may span at most 31 days",
  });

export const createBookingBody = z.object({
  resourceId: z.uuid(),
  start: instant,
  end: instant,
  kind: z.enum(BOOKING_KINDS).default("customer"),
  channel: z.enum(BOOKING_CHANNELS).default("reception"),
  holdMinutes: z.number().int().min(1).max(60).optional(),
  contactName: z.string().trim().min(1).max(120).optional(),
  contactPhone: phone.optional(),
  notes: z.string().max(2000).optional(),
  reason: reason.optional(),
});

export const createBlockBody = z.object({
  resourceId: z.uuid(),
  start: instant,
  end: instant,
  reason,
});

export const transitionBody = z.object({
  to: z.enum(["confirmed", "pending_payment", "cancelled", "checked_in", "completed", "no_show"]),
  reason: reason.optional(),
});

export const moveBody = z.object({ start: instant, end: instant, reason });
export const latePaymentBody = z.object({ reason });

export const recurringBody = z.object({
  resourceId: z.uuid(),
  weekday: z.number().int().min(1).max(7).describe("ISO weekday, 1 = Monday"),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  durationMinutes: z.number().int().min(15).max(600),
  from: businessDate,
  to: businessDate,
  intervalWeeks: z.number().int().min(1).max(4).default(1),
  kind: z.enum(["customer", "academy", "internal"]).default("customer"),
  contactName: z.string().trim().min(1).max(120).optional(),
  contactPhone: phone.optional(),
  notes: z.string().max(2000).optional(),
  skipConflicts: z.boolean().default(false),
});

export function issues(e: z.ZodError) {
  return e.issues.map((i) => ({ path: i.path.join(".") || "(root)", message: i.message }));
}
