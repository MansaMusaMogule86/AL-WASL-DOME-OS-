/**
 * Phase 02 E2E against a REAL Supabase stack: REST API v1 (auth, CSRF,
 * idempotency, conflicts, problem+json, permissions) and the facilities page.
 * Requires E2E_SUPABASE=1, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ADMIN_DATABASE_URL.
 */
import { randomBytes, randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import postgres from "postgres";
import { addDays, businessDateOf, formatDateTime, zonedTimeToInstant, type BusinessDate } from "../../src/lib/dates";
import { applyFacilityConfig, demoFacilityConfig, facilityConfigSchema } from "../../src/modules/facilities/config";
import { enrolMfa, signIn, TotpBook } from "./support/staff";

const enabled = process.env.E2E_SUPABASE === "1";
test.skip(!enabled, "requires a running Supabase stack");
test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

const run = randomBytes(4).toString("hex");
const owner = { email: `bk-owner-${run}@example.com`, password: `Owner-${randomBytes(6).toString("hex")}A1` };
const recep = { email: `bk-recep-${run}@example.com`, password: `Recep-${randomBytes(6).toString("hex")}A1` };
const totps = new TotpBook();
const D: BusinessDate = addDays(businessDateOf(new Date()), 21);
const at = (hhmm: string, date: BusinessDate = D) => zonedTimeToInstant(date, hhmm).toISOString();
const resources: Record<string, string> = {};
let ownerPage: Page;

function post(req: APIRequestContext, baseURL: string, path: string, data: unknown, headers: Record<string, string> = {}) {
  return req.post(path, { data, headers: { origin: baseURL, ...headers } });
}

test.beforeAll(async () => {
  if (!enabled) return;
  const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  }).auth.admin;
  const o = await admin.createUser({ email: owner.email, password: owner.password, email_confirm: true });
  const r = await admin.createUser({ email: recep.email, password: recep.password, email_confirm: true });
  if (o.error || r.error) throw o.error ?? r.error;
  const sql = postgres(process.env.ADMIN_DATABASE_URL!, { max: 1, onnotice: () => {} });
  const slug = `e2e-bk-${run}`;
  const [org] = await sql`select app_private.bootstrap_organization(${slug}, 'E2E TEST LLC', ${`E2E Bookings ${run}`},
                                                                     'اختبار الحجوزات', ${o.data.user!.id}, true) as id`;
  await sql`insert into app.organization_members (organization_id, user_id, role_id)
            select ${org!.id}, ${r.data.user!.id}, id from app.roles where organization_id is null and key = 'receptionist'`;
  await applyFacilityConfig(sql, facilityConfigSchema.parse(demoFacilityConfig(slug)));
  for (const row of await sql`select code, id from app.facility_resources where organization_id = ${org!.id}`) {
    resources[row.code as string] = row.id as string;
  }
  await sql.end();
});

test("unauthenticated API calls get 401 problem+json", async ({ request }) => {
  const res = await request.get("/api/v1/resources");
  expect(res.status()).toBe(401);
  expect(res.headers()["content-type"]).toContain("application/problem+json");
  expect(await res.json()).toMatchObject({ code: "UNAUTHENTICATED", status: 401 });
});

test("owner (MFA) lists resources and availability", async ({ browser }) => {
  ownerPage = await (await browser.newContext()).newPage();
  await signIn(ownerPage, owner);
  await enrolMfa(ownerPage, totps, "owner");
  await expect(ownerPage).toHaveURL(/\/en\/app$/);

  const res = await ownerPage.request.get("/api/v1/resources");
  expect(res.status()).toBe(200);
  const { data } = await res.json();
  expect(data.map((r: { code: string }) => r.code).sort()).toEqual(
    ["FULL-DOME", "OUTDOOR-2", "OUTDOOR-5", "PARTY", "PITCH-1", ...["1A", "1B", "1C"].map((x) => `PITCH-${x}`), "PITCH-2",
     ...["2A", "2B", "2C"].map((x) => `PITCH-${x}`), "PITCH-3", ...["3A", "3B", "3C"].map((x) => `PITCH-${x}`)].sort());
  expect(data.find((r: { code: string }) => r.code === "FULL-DOME").units.slice().sort()).toEqual(
    [1, 2, 3].flatMap((n) => [`IN-${n}`, `IN-${n}A`, `IN-${n}B`, `IN-${n}C`]).sort());

  const av = await ownerPage.request.get(`/api/v1/availability?resourceId=${resources["PITCH-1"]}&date=${D}`);
  const slots = (await av.json()).data;
  expect(slots).toHaveLength(36);
  expect(slots.every((s: { status: string }) => s.status === "available")).toBe(true);
});

test("creating bookings: Origin, Idempotency-Key, pricing, conflicts", async ({ baseURL }) => {
  const req = ownerPage.request;
  const body = { resourceId: resources["PITCH-1"], start: at("18:00"), end: at("19:00"), contactName: "DEMO Customer" };

  const noOrigin = await req.post("/api/v1/bookings", { data: body, headers: { "idempotency-key": randomUUID() } });
  expect(noOrigin.status()).toBe(403);
  expect((await noOrigin.json()).code).toBe("CSRF");

  const noKey = await post(req, baseURL!, "/api/v1/bookings", body);
  expect(noKey.status()).toBe(400);
  expect((await noKey.json()).code).toBe("IDEMPOTENCY_KEY_REQUIRED");

  const key = `e2e-${randomUUID()}`;
  const first = await post(req, baseURL!, "/api/v1/bookings", body, { "idempotency-key": key });
  expect(first.status()).toBe(201);
  const booking = (await first.json()).data;
  expect(booking).toMatchObject({ status: "confirmed", price: { amountMinor: "30000", currency: "AED" }, isDemo: true }); // DEMO organization → every booking is flagged (migration 1900)
  expect(booking.reference).toMatch(/^BK-\d{6}-[A-Z0-9]{5}$/);

  const retry = await post(req, baseURL!, "/api/v1/bookings", body, { "idempotency-key": key });
  expect((await retry.json()).data.id).toBe(booking.id);

  const clash = await post(req, baseURL!, "/api/v1/bookings",
    { resourceId: resources["FULL-DOME"], start: at("18:30"), end: at("19:30") }, { "idempotency-key": randomUUID() });
  expect(clash.status()).toBe(409);
  expect(await clash.json()).toMatchObject({ code: "SLOT_UNAVAILABLE", status: 409 });
  expect(clash.headers()["content-type"]).toContain("application/problem+json");

  const misaligned = await post(req, baseURL!, "/api/v1/bookings",
    { resourceId: resources["PITCH-2"], start: at("18:10"), end: at("19:10") }, { "idempotency-key": randomUUID() });
  expect((await misaligned.json()).code).toBe("MISALIGNED_SLOT");

  const invalid = await post(req, baseURL!, "/api/v1/bookings", { resourceId: "nope" }, { "idempotency-key": randomUUID() });
  expect(invalid.status()).toBe(422);
  expect((await invalid.json()).errors.length).toBeGreaterThan(0);

  const av = await req.get(`/api/v1/availability?resourceId=${resources["FULL-DOME"]}&date=${D}`);
  const booked = (await av.json()).data.filter((s: { status: string }) => s.status === "booked");
  expect(booked.map((s: { start: string }) => s.start)).toEqual([at("18:00"), at("18:30")]);
});

test("holds, cancellation with reason, and listing", async ({ baseURL }) => {
  const req = ownerPage.request;
  const hold = await post(req, baseURL!, "/api/v1/bookings",
    { resourceId: resources["PITCH-3"], start: at("20:00"), end: at("21:00"), holdMinutes: 10 },
    { "idempotency-key": randomUUID() });
  const held = (await hold.json()).data;
  expect(held.status).toBe("held");
  expect(held.holdExpiresAt).toBeTruthy();

  const noReason = await post(req, baseURL!, `/api/v1/bookings/${held.id}/transition`, { to: "cancelled" });
  expect((await noReason.json()).code).toBe("REASON_REQUIRED");
  const cancelled = await post(req, baseURL!, `/api/v1/bookings/${held.id}/transition`, { to: "cancelled", reason: "DEMO customer changed plans" });
  expect((await cancelled.json()).data.status).toBe("cancelled");

  const list = await req.get(`/api/v1/bookings?from=${D}&to=${D}`);
  const rows = (await list.json()).data as { status: string; resource: { code: string } }[];
  expect(rows.map((r) => `${r.resource.code}:${r.status}`).sort()).toEqual(["PITCH-1:confirmed", "PITCH-3:cancelled"]);
});

test("receptionist permissions are enforced by the API", async ({ browser, baseURL }) => {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, recep);
  await enrolMfa(page, totps, "recep");
  await expect(page).toHaveURL(/\/en\/app$/);
  const ok = await post(page.request, baseURL!, "/api/v1/bookings",
    { resourceId: resources["PITCH-2"], start: at("12:00"), end: at("13:00") }, { "idempotency-key": randomUUID() });
  expect(ok.status()).toBe(201);
  const block = await post(page.request, baseURL!, "/api/v1/blocks",
    { resourceId: resources["PITCH-2"], start: at("14:00"), end: at("15:00"), reason: "DEMO" }, { "idempotency-key": randomUUID() });
  expect(block.status()).toBe(403);
  const series = await post(page.request, baseURL!, "/api/v1/recurring-bookings/preview",
    { resourceId: resources["PITCH-2"], weekday: 1, startTime: "10:00", durationMinutes: 60, from: D, to: addDays(D, 14) });
  expect(series.status()).toBe(403);
});

test("facilities page shows the grid and DEMO banner; axe clean in both languages", async () => {
  for (const locale of ["en", "ar"] as const) {
    await ownerPage.goto(`/${locale}/app/facilities?date=${D}`);
    await expect(ownerPage.getByRole("heading", { level: 1 })).toHaveText(locale === "en" ? "Facilities & availability" : "المرافق والتوفر");
    await expect(ownerPage.getByText(locale === "en" ? "Demonstration layout" : "تخطيط تجريبي")).toBeVisible();
    const results = await new AxeBuilder({ page: ownerPage }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    const blocking = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect({ locale, violations: blocking.map((v) => v.id) }).toEqual({ locale, violations: [] });
  }
  await ownerPage.goto(`/en/app/facilities?date=${D}`);
  const label = (hhmm: string) => formatDateTime(new Date(at(hhmm)), "en", undefined, { timeStyle: "short" });
  await expect(ownerPage.getByText(`${label("18:00")}–${label("18:30")}: Booked`).first()).toBeAttached();
  await ownerPage.screenshot({ path: "test-results/facilities-en.png", fullPage: true });
});

test("OpenAPI document is served", async ({ request }) => {
  const res = await request.get("/api/v1/openapi.json");
  expect(res.status()).toBe(200);
  expect((await res.json()).paths["/bookings"].post.parameters[0].name).toBe("Idempotency-Key");
});
