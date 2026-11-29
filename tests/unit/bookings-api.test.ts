import { describe, expect, it } from "vitest";
import { isRetryable, mapDbError, sqlStateOf } from "@/modules/bookings/errors";
import { buildOpenApi } from "@/modules/bookings/openapi";
import { createBookingBody, listBookingsQuery, recurringBody } from "@/modules/bookings/schemas";

describe("database error mapping", () => {
  it.each([
    ["23P01", 409, "SLOT_UNAVAILABLE"],
    ["42501", 403, "FORBIDDEN"],
    ["AW010", 422, "MISALIGNED_SLOT"],
    ["AW011", 422, "OUTSIDE_OPERATING_HOURS"],
    ["AW013", 422, "IN_PAST"],
    ["AW021", 409, "IDEMPOTENCY_CONFLICT"],
    ["AW024", 422, "REASON_REQUIRED"],
  ])("%s → %s %s", (code, status, apiCode) => {
    expect(mapDbError({ cause: { code } })).toMatchObject({ status, code: apiCode });
    expect(mapDbError({ code })).toMatchObject({ status, code: apiCode });
  });

  it("unknown or malformed errors become INTERNAL without leaking messages", () => {
    expect(mapDbError(new Error("relation app.secret does not exist"))).toEqual({
      status: 500, code: "INTERNAL", title: "Something went wrong.",
    });
    expect(sqlStateOf({ code: "not-a-sqlstate" })).toBeUndefined();
  });

  it("only serialization failures and deadlocks are retried", () => {
    expect(isRetryable({ code: "40001" })).toBe(true);
    expect(isRetryable({ cause: { code: "40P01" } })).toBe(true);
    expect(isRetryable({ code: "23P01" })).toBe(false);
  });
});

describe("request schemas", () => {
  const base = { resourceId: "00000000-0000-4000-8000-000000000001", start: "2026-12-01T14:00:00Z", end: "2026-12-01T15:00:00Z" };
  it("applies defaults and rejects bad input", () => {
    expect(createBookingBody.parse(base)).toMatchObject({ kind: "customer", channel: "reception" });
    expect(createBookingBody.safeParse({ ...base, start: "tomorrow" }).success).toBe(false);
    expect(createBookingBody.safeParse({ ...base, kind: "maintenance" }).success).toBe(false); // blocks use /blocks
    expect(createBookingBody.safeParse({ ...base, holdMinutes: 120 }).success).toBe(false);
    expect(createBookingBody.safeParse({ ...base, contactPhone: "0501234567" }).success).toBe(false);
  });
  it("limits list ranges to 31 days and rejects inverted ranges", () => {
    expect(listBookingsQuery.safeParse({ from: "2026-12-01", to: "2026-12-31" }).success).toBe(true);
    expect(listBookingsQuery.safeParse({ from: "2026-12-01", to: "2027-01-15" }).success).toBe(false);
    expect(listBookingsQuery.safeParse({ from: "2026-12-10", to: "2026-12-01" }).success).toBe(false);
  });
  it("validates recurring series input", () => {
    expect(recurringBody.safeParse({ resourceId: base.resourceId, weekday: 8, startTime: "19:00", durationMinutes: 60, from: "2026-12-01", to: "2026-12-29" }).success).toBe(false);
    expect(recurringBody.parse({ resourceId: base.resourceId, weekday: 2, startTime: "19:00", durationMinutes: 60, from: "2026-12-01", to: "2026-12-29" })).toMatchObject({ intervalWeeks: 1, skipConflicts: false });
  });
});

describe("OpenAPI document", () => {
  it("documents every route with schemas and an Idempotency-Key on creating POSTs", () => {
    const doc = buildOpenApi();
    expect(doc.openapi).toBe("3.1.0");
    expect(Object.keys(doc.paths).sort()).toEqual([
      "/availability", "/blocks", "/bookings", "/bookings/{id}", "/bookings/{id}/late-payment", "/bookings/{id}/move",
      "/bookings/{id}/transition", "/notifications", "/notifications/preferences", "/notifications/read",
      "/recurring-bookings", "/recurring-bookings/preview", "/resources",
    ]);
    const post = doc.paths["/bookings"].post;
    expect(post.parameters[0]).toMatchObject({ name: "Idempotency-Key", required: true });
    const props = (post.requestBody.content["application/json"].schema as { properties: Record<string, unknown> }).properties;
    expect(Object.keys(props)).toEqual(expect.arrayContaining(["resourceId", "start", "end", "holdMinutes"]));
    expect(doc.paths["/bookings"].get.parameters.map((p: { name: string }) => p.name).sort()).toEqual(["from", "resourceId", "status", "to"]);
  });
});
