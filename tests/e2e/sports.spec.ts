/**
 * Sports & events (D-050) against a REAL Supabase stack: the staff journey through games (waitlist), teams, a league
 * (fixtures → result → table), a knockout, an event with tickets and door check-in, and a party — plus axe on every
 * page in English and Arabic. Requires E2E_SUPABASE=1, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ADMIN_DATABASE_URL.
 */
import { randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { addDays, businessDateOf, type BusinessDate } from "../../src/lib/dates";
import { applyFacilityConfig, demoFacilityConfig, facilityConfigSchema } from "../../src/modules/facilities/config";
import { enrolMfa, signIn, TotpBook } from "./support/staff";

const enabled = process.env.E2E_SUPABASE === "1";
test.skip(!enabled, "requires a running Supabase stack");
test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const run = randomBytes(4).toString("hex");
const owner = { email: `sp-owner-${run}@example.com`, password: `Owner-${randomBytes(6).toString("hex")}A1` };
const organizer = { email: `sp-organizer-${run}@example.com`, password: `Organizer-${randomBytes(6).toString("hex")}A1` };
const totps = new TotpBook();
const D: BusinessDate = addDays(businessDateOf(new Date()), 20);
let page: Page;

test.beforeAll(async ({ browser }) => {
  if (!enabled) return;
  const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }).auth.admin;
  const o = await admin.createUser({ email: owner.email, password: owner.password, email_confirm: true });
  if (o.error) throw o.error;
  const sql = postgres(process.env.ADMIN_DATABASE_URL!, { max: 1, onnotice: () => {} });
  const slug = `e2e-sp-${run}`;
  const [org] = await sql`select app_private.bootstrap_organization(${slug}, 'E2E TEST LLC', ${`E2E Sports ${run}`}, 'اختبار الرياضة', ${o.data.user!.id}, true) as id`;
  const g = await admin.createUser({ email: organizer.email, password: organizer.password, email_confirm: true, user_metadata: { full_name: "E2E Organizer" } });
  if (g.error) throw g.error;
  await sql`insert into app.organization_members (organization_id, user_id, role_id)
            select ${org!.id}, ${g.data.user!.id}, id from app.roles where organization_id is null and key = 'organizer'`;
  await applyFacilityConfig(sql, facilityConfigSchema.parse(demoFacilityConfig(slug)));
  await sql.end();
  page = await (await browser.newContext()).newPage();
  await signIn(page, owner);
  await enrolMfa(page, totps, "owner");
  await expect(page).toHaveURL(/\/en\/app$/); // enrolment finished: aal2 session
});

const shot = (name: string) => page.screenshot({ path: `test-results/sports-${name}.png`, fullPage: true });
const ok = (text: RegExp | string) => expect(page.getByText(text).first()).toBeVisible();

test("a game books the pitch; the third player of two places is waitlisted", async () => {
  await page.goto("/en/app/games");
  await page.getByLabel("Title").fill("E2E Friday 6-a-side");
  await page.getByLabel("Date").fill(D);
  await page.getByLabel("Start").fill("19:00");
  await page.getByLabel("End").fill("20:00");
  await page.getByLabel("Capacity").fill("2");
  await page.getByRole("button", { name: "Book pitch and create game" }).click();
  await ok("Game created and pitch booked.");
  for (const name of ["E2E Ali", "E2E Omar", "E2E Sara"]) {
    await page.getByLabel("Player name").fill(name);
    await page.getByRole("button", { name: "Register", exact: true }).click();
    // Wait for this player's own row: the previous "Player added." notice is still on screen, so it proves nothing.
    await expect(page.getByRole("row", { name: new RegExp(name) })).toBeVisible();
  }
  const sara = page.getByRole("row", { name: /E2E Sara/ });
  await expect(sara.getByText("Waitlist")).toBeVisible();
  await page.getByRole("row", { name: /E2E Ali/ }).getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("row", { name: /E2E Sara/ }).getByText("Registered")).toBeVisible(); // promoted
  await shot("game");

  // The same pitch and time cannot be booked again.
  await page.goto("/en/app/games");
  await page.getByLabel("Title").fill("E2E Clash");
  await page.getByLabel("Date").fill(D);
  await page.getByLabel("Start").fill("19:00");
  await page.getByLabel("End").fill("20:00");
  await page.getByRole("button", { name: "Book pitch and create game" }).click();
  await ok("That time is no longer available.");
});

test("teams → league: fixtures, a result and the live table", async () => {
  for (const name of ["E2E Lions", "E2E Tigers", "E2E Bears"]) {
    await page.goto("/en/app/teams");
    await page.getByLabel("Team", { exact: true }).fill(name);
    await page.getByRole("button", { name: "Create team" }).click();
    await ok("Team created.");
  }
  await page.goto("/en/app/leagues");
  await page.getByLabel("Name").fill("E2E Winter League");
  await page.getByRole("button", { name: "Create league" }).click();
  await ok(/Competition created/);
  for (const name of ["E2E Lions", "E2E Tigers", "E2E Bears"]) {
    await page.getByLabel("Team", { exact: true }).selectOption({ label: name });
    await page.getByRole("button", { name: "Enter team" }).click();
    await ok("Team entered.");
  }
  await page.getByRole("button", { name: "Generate fixtures" }).click();
  await ok("Fixtures generated.");
  await expect(page.getByRole("heading", { name: "Round 3" })).toBeVisible();

  const result = page.getByRole("form", { name: "Result" }).first();
  await result.getByLabel("Home").fill("2");
  await result.getByLabel("Away").fill("1");
  await result.getByRole("button", { name: "Save result" }).click();
  await ok("Result saved.");
  const ev = page.getByRole("form", { name: "Record goal / card" }).first();
  await page.getByText("Record goal / card").first().click();
  await ev.getByLabel("Name (if not listed)").fill("E2E Striker");
  await ev.getByRole("button", { name: "Record" }).click();
  await ok("Recorded.");
  await expect(page.getByRole("table", { name: "Top scorers" })).toContainText("E2E Striker");
  const table = page.getByRole("table", { name: "Standings" });
  await expect(table.getByRole("row").nth(1)).toContainText("3"); // the winner leads with 3 points
  await shot("league");
});

test("knockout: three teams give a bye to the top seed", async () => {
  await page.goto("/en/app/tournaments");
  await page.getByLabel("Name").fill("E2E Cup");
  await page.getByRole("button", { name: "Create tournament" }).click();
  for (const name of ["E2E Lions", "E2E Tigers", "E2E Bears"]) {
    await page.getByLabel("Team", { exact: true }).selectOption({ label: name });
    await page.getByRole("button", { name: "Enter team" }).click();
    await ok("Team entered.");
  }
  await page.getByRole("button", { name: "Generate fixtures" }).click();
  await expect(page.getByRole("heading", { name: "Final", exact: true })).toBeVisible();
  await expect(page.getByText("bye").first()).toBeVisible();
  await shot("knockout");
});

test("group stage + knockout: two groups, then the bracket", async () => {
  await page.goto("/en/app/teams");
  await page.getByLabel("Team", { exact: true }).fill("E2E Wolves");
  await page.getByRole("button", { name: "Create team" }).click();
  await page.goto("/en/app/tournaments");
  await page.getByLabel("Name").fill("E2E Groups Cup");
  await page.getByLabel("Format").selectOption("group_knockout");
  await page.getByLabel("Groups").fill("2");
  await page.getByLabel("Qualify per group").fill("1");
  await page.getByRole("button", { name: "Create tournament" }).click();
  await ok(/Competition created/);
  for (const name of ["E2E Lions", "E2E Tigers", "E2E Bears", "E2E Wolves"]) {
    await page.getByLabel("Team", { exact: true }).selectOption({ label: name });
    await page.getByRole("button", { name: "Enter team" }).click();
    await ok("Team entered.");
  }
  await page.getByRole("button", { name: "Generate fixtures" }).click();
  await expect(page.getByRole("heading", { name: "Group A" })).toBeVisible();
  for (let i = 0; i < 2; i++) {
    const f = page.getByRole("form", { name: "Result" }).nth(i);
    await f.getByLabel("Home").fill("1");
    await f.getByLabel("Away").fill("0");
    await f.getByRole("button", { name: "Save result" }).click();
    await ok("Result saved.");
  }
  await page.getByRole("button", { name: "Create knockout stage" }).click();
  await ok("Knockout stage created.");
  await expect(page.getByRole("heading", { name: "Final", exact: true })).toBeVisible();
  await shot("groups");
});

test("event: ticket type, publish, issue, door check-in once", async () => {
  await page.goto("/en/app/events");
  await page.getByLabel("Title").fill("E2E Final screening");
  await page.getByLabel("Date", { exact: true }).fill(D);
  await page.getByLabel("Ticketed").check();
  await page.getByRole("button", { name: "Create event" }).click();
  await ok(/Event created/);
  await page.locator("#tt-name").fill("Entry");
  await page.locator("#tt-qty").fill("10");
  await page.getByRole("button", { name: "Add ticket type" }).click();
  await ok("Ticket type added.");
  await page.getByRole("button", { name: "Publish" }).click();
  await ok("Saved.");
  await page.locator("#ti-name").fill("E2E Guest");
  await page.locator("#ti-count").fill("2");
  await page.getByRole("button", { name: "Issue", exact: true }).click();
  await ok("Tickets issued — give these codes to the holder:");
  const code = (await page.locator("span.font-mono").first().innerText()).trim().split(/\s+/)[0]!;
  expect(code).toMatch(/^TK-[A-Z0-9]{8}$/);
  await shot("event");
  await page.getByRole("link", { name: `Open ticket ${code} with QR code` }).click();
  await expect(page.getByRole("img", { name: `QR code for ticket ${code}` })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Save image" }).click()]);
  expect(download.suggestedFilename()).toBe(`${code}.png`);
  await shot("ticket-qr");

  await page.goto("/en/app/ticketing");
  await page.getByLabel("Ticket code").fill(code.toLowerCase());
  await page.getByRole("button", { name: "Check in", exact: true }).click();
  await ok("Ticket checked in. Welcome in!");
  await page.getByLabel("Ticket code").fill(code);
  await page.getByRole("button", { name: "Check in", exact: true }).click();
  await ok("Unknown ticket, already used, or void.");
  await shot("ticketing");
});

test("party: package sets the length; the party area is booked", async () => {
  await page.goto("/en/app/parties");
  const pkg = page.getByRole("form", { name: "Add package" });
  await pkg.getByLabel("Name (English)").fill("E2E Birthday 2h");
  await pkg.getByLabel("Max guests").fill("20");
  await pkg.getByRole("button", { name: "Add package" }).click();
  await ok("Package added.");
  await page.getByLabel("Date").first().fill(D);
  await page.getByLabel("Package", { exact: true }).selectOption({ label: "E2E Birthday 2h · 120 min" });
  await page.getByLabel("Host", { exact: true }).fill("E2E Parent");
  await page.getByRole("button", { name: "Book and create party" }).click();
  await ok("Party booked.");
  await expect(page.getByRole("row", { name: /E2E Parent/ })).toContainText("E2E Birthday 2h");
  await shot("parties");
});

test("organizer portal: request → staff approval → organizer runs registrations", async ({ browser }) => {
  const org = await (await browser.newContext()).newPage();
  await signIn(org, organizer);
  await enrolMfa(org, totps, "organizer");                   // organizers need MFA too (D-053)
  await expect(org).toHaveURL(/\/en\/organizer$/);          // non-staff: to the portal, never the dashboard
  await org.getByLabel("Title").fill("E2E Thursday kickabout");
  await org.getByRole("button", { name: "Send request" }).click();
  await expect(org.getByText("Request sent. Staff will approve or reject it.")).toBeVisible();
  await expect(org.getByText("Waiting for approval")).toBeVisible();
  await org.goto("/en/app/games");
  await expect(org).toHaveURL(/\/en\/organizer$/);          // staff pages are closed to organizers

  await page.goto("/en/app/games");
  await expect(page.getByRole("heading", { name: /Organizer requests/ })).toBeVisible();
  await page.getByRole("button", { name: "Approve and book pitch" }).click();
  await ok("Request decided.");
  await shot("organizer-approved");

  await org.goto("/en/organizer");
  await org.getByRole("link", { name: "E2E Thursday kickabout" }).click();
  await org.getByLabel("Player name").fill("E2E Guest Player");
  await org.getByRole("button", { name: "Register", exact: true }).click();
  await expect(org.getByRole("row", { name: /E2E Guest Player/ })).toContainText("Registered");
  await org.screenshot({ path: "test-results/sports-organizer-portal.png", fullPage: true });
  const res = await new AxeBuilder({ page: org }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(res.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  // Approval opened the new game; it is linked to its organizer. Invite dialog for organizers exists for owners.
  await expect(page.getByRole("heading", { name: "E2E Thursday kickabout" })).toBeVisible();
  await page.goto("/en/app/games");
  await expect(page.getByText("E2E Organizer").first()).toBeVisible(); // listed among organizers
  await page.getByRole("button", { name: "Invite organizer" }).click();
  await page.getByLabel("Invitee email").fill(`sp-new-org-${run}@example.com`);
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(page.getByTestId("invite-url")).toHaveValue(/\/en\/invite\//);
});

test("every sports page passes axe in English and Arabic (RTL)", async () => {
  for (const locale of ["en", "ar"]) {
    for (const p of ["games", "teams", "leagues", "tournaments", "events", "ticketing", "parties"]) {
      await page.goto(`/${locale}/app/${p}`);
      if (locale === "ar") await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      const res = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      const blocking = res.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect({ p, locale, v: blocking.map((v) => `${v.id} → ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`) }).toEqual({ p, locale, v: [] });
    }
  }
  await page.goto("/ar/app/games");
  await shot("games-ar");
});
