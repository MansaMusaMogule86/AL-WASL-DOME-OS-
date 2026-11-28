import { describe, expect, it } from "vitest";
import { SENTRY_DATA_COLLECTION } from "@/lib/observability/sentry-options";

describe("Sentry data collection policy", () => {
  it("never collects cookies, bodies, query strings or user info", () => {
    expect(SENTRY_DATA_COLLECTION.cookies).toBe(false);
    expect(SENTRY_DATA_COLLECTION.httpBodies).toEqual([]);
    expect(SENTRY_DATA_COLLECTION.urlQueryParams).toBe(false);
    expect(SENTRY_DATA_COLLECTION.userInfo).toBe(false);
    expect(SENTRY_DATA_COLLECTION.httpHeaders.request.allow).not.toContain("cookie");
    expect(SENTRY_DATA_COLLECTION.httpHeaders.request.allow).not.toContain("authorization");
  });
});
