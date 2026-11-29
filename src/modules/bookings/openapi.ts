/**
 * OpenAPI 3.1 document for /api/v1, generated from the same Zod schemas the
 * route handlers validate with (no drift). Served at /api/v1/openapi.json.
 */
import { z } from "zod";
import {
  availabilityQuery,
  createBlockBody,
  createBookingBody,
  latePaymentBody,
  listBookingsQuery,
  moveBody,
  recurringBody,
  transitionBody,
} from "./schemas";
import { listQuerySchema as notificationsQuery, markSchema, preferenceSchema } from "@/modules/notifications/schemas";

const schema = (s: z.ZodType) => z.toJSONSchema(s, { target: "openapi-3.0", io: "input" });

const problemRef = { $ref: "#/components/schemas/Problem" };
const errors = (...codes: number[]) =>
  Object.fromEntries(
    codes.map((c) => [String(c), { description: `Problem (${c})`, content: { "application/problem+json": { schema: problemRef } } }]),
  );
const ok = (description: string) => ({ description, content: { "application/json": { schema: { type: "object" } } } });
const body = (s: z.ZodType) => ({ required: true, content: { "application/json": { schema: schema(s) } } });
const idempotency = {
  name: "Idempotency-Key",
  in: "header",
  required: true,
  description: "Unique key per logical request (8–128 chars). Retries with the same key return the same booking.",
  schema: { type: "string", minLength: 8, maxLength: 128 },
};
const idParam = { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } };

function queryParams(s: z.ZodObject) {
  const js = schema(s) as { properties?: Record<string, unknown>; required?: string[] };
  return Object.entries(js.properties ?? {}).map(([name, sch]) => ({
    name,
    in: "query",
    required: (js.required ?? []).includes(name),
    schema: sch,
  }));
}

export function buildOpenApi() {
  return {
    openapi: "3.1.0",
    info: {
      title: "AL WASL DOME OS API",
      version: "1.0.0-phase02",
      description:
        "Staff API (session cookie + MFA). Money is { amountMinor: string, currency } in minor units (fils). " +
        "Instants are ISO 8601 UTC; business dates are YYYY-MM-DD in Asia/Dubai. Mutations require a same-origin Origin header.",
    },
    servers: [{ url: "/api/v1" }],
    components: {
      securitySchemes: { session: { type: "apiKey", in: "cookie", name: "sb-access-token" } },
      schemas: {
        Problem: {
          type: "object",
          required: ["type", "title", "status", "code"],
          properties: {
            type: { type: "string" },
            title: { type: "string" },
            status: { type: "integer" },
            code: {
              type: "string",
              enum: [
                "UNAUTHENTICATED", "MFA_REQUIRED", "FORBIDDEN", "CSRF", "RATE_LIMITED", "NOT_FOUND", "INVALID_JSON",
                "VALIDATION_FAILED", "IDEMPOTENCY_KEY_REQUIRED", "SLOT_UNAVAILABLE", "MISALIGNED_SLOT",
                "OUTSIDE_OPERATING_HOURS", "CLOSED", "IN_PAST", "INVALID_DURATION", "RESOURCE_UNAVAILABLE", "NO_PRICE",
                "INVALID_TRANSITION", "IDEMPOTENCY_CONFLICT", "RECURRING_CONFLICT", "REASON_REQUIRED", "INTERNAL",
              ],
            },
            detail: { type: "string" },
            traceId: { type: "string" },
            errors: { type: "array", items: { type: "object", properties: { path: { type: "string" }, message: { type: "string" } } } },
          },
        },
      },
    },
    security: [{ session: [] }],
    paths: {
      "/resources": { get: { summary: "List bookable resources with their physical units", responses: { "200": ok("Resources"), ...errors(401, 403) } } },
      "/availability": {
        get: {
          summary: "Slot grid for one resource and business date",
          parameters: queryParams(availabilityQuery),
          responses: { "200": ok("Slots"), ...errors(401, 403, 404, 422) },
        },
      },
      "/bookings": {
        get: {
          summary: "List bookings overlapping a date range (≤ 31 days)",
          parameters: queryParams(listBookingsQuery),
          responses: { "200": ok("Bookings"), ...errors(401, 403, 422) },
        },
        post: {
          summary: "Create a booking or a temporary hold (holdMinutes)",
          parameters: [idempotency],
          requestBody: body(createBookingBody),
          responses: { "201": ok("Created booking"), ...errors(400, 401, 403, 409, 422, 429) },
        },
      },
      "/bookings/{id}": { get: { summary: "Get a booking", parameters: [idParam], responses: { "200": ok("Booking"), ...errors(401, 403, 404) } } },
      "/bookings/{id}/transition": {
        post: {
          summary: "Change booking status (confirm, cancel, check in, complete, no-show)",
          parameters: [idParam],
          requestBody: body(transitionBody),
          responses: { "200": ok("Updated booking"), ...errors(401, 403, 404, 409, 422) },
        },
      },
      "/bookings/{id}/move": {
        post: {
          summary: "Atomically move a booking to a new time",
          parameters: [idParam],
          requestBody: body(moveBody),
          responses: { "201": ok("New booking"), ...errors(401, 403, 404, 409, 422) },
        },
      },
      "/bookings/{id}/late-payment": {
        post: {
          summary: "Confirm a payment received after the hold expired (re-books if still free)",
          parameters: [idParam],
          requestBody: body(latePaymentBody),
          responses: { "200": ok("Confirmed"), "409": ok("outcome = slot_unavailable — refund required"), ...errors(401, 403, 404) },
        },
      },
      "/blocks": {
        post: {
          summary: "Create a maintenance block",
          parameters: [idempotency],
          requestBody: body(createBlockBody),
          responses: { "201": ok("Created block"), ...errors(400, 401, 403, 409, 422) },
        },
      },
      "/recurring-bookings/preview": {
        post: { summary: "Preview a weekly series (no writes)", requestBody: body(recurringBody), responses: { "200": ok("Occurrences"), ...errors(401, 403, 422) } },
      },
      "/recurring-bookings": {
        post: {
          summary: "Create a weekly series (all-or-nothing unless skipConflicts)",
          requestBody: body(recurringBody),
          responses: { "201": ok("Series"), ...errors(401, 403, 409, 422) },
        },
      },
      "/notifications": {
        get: {
          summary: "The signed-in staff member's own notifications (newest first) and unread count",
          parameters: queryParams(notificationsQuery),
          responses: { "200": ok("Notifications"), ...errors(401, 403, 422) },
        },
      },
      "/notifications/read": {
        post: {
          summary: "Mark own notifications read or unread (ids, or all)",
          requestBody: body(markSchema),
          responses: { "200": ok("Changed count and unread count"), ...errors(400, 401, 403, 422, 429) },
        },
      },
      "/notifications/preferences": {
        get: { summary: "Own in-app notification preferences per category", responses: { "200": ok("Preferences"), ...errors(401, 403) } },
        put: {
          summary: "Mute or unmute one category (in-app channel)",
          requestBody: body(preferenceSchema),
          responses: { "200": ok("Preferences"), ...errors(400, 401, 403, 422, 429) },
        },
      },
    },
  };
}
