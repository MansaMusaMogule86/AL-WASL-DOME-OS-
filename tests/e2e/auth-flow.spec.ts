/**
 * Full staff journey against a REAL Supabase stack (AC5, AC7 shell).
 * Requires: E2E_SUPABASE=1, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (test
 * harness only, to create the first user), ADMIN_DATABASE_URL (bootstrap).
 * Runs in CI job `supabase-e2e`; skipped elsewhere and reported as skipped.
 */
import { randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { enrolMfa as enrol, signIn, TotpBook, verifyMfa as verify } from "./support/staff";

const enabled = process.env.E2E_SUPABASE === "1";
test.skip(!enabled, "requires a running Supabase stack (CI job supabase-e2e)");
test.describe.configure({ mode: "serial" });
// A fresh (non-replayed) TOTP may take up to one 30 s window.
test.setTimeout(90_000);

const run = randomBytes(4).toString("hex");
const owner = { email: `owner-${run}@example.com`, password: `Owner-${randomBytes(6).toString("hex")}A1` };
const recep = { email: `recep-${run}@example.com`, password: `Recep-${randomBytes(6).toString("hex")}A1` };
let inviteUrl = "";
const totps = new TotpBook();

// First dashboard visit opens the modal guided-tour welcome (guide feature); dismiss it like a user would.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByRole("button", { name: "Explore on My Own" }), async (button) => {
    await button.click();
  });
});

test.beforeAll(async () => {
  if (!enabled) return;
  const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  }).auth.admin;
  const { data, error } = await admin.createUser({ email: owner.email, password: owner.password, email_confirm: true });
  if (error) throw error;
  const sql = postgres(process.env.ADMIN_DATABASE_URL!, { max: 1 });
  await sql`select app_private.bootstrap_organization(${`e2e-${run}`}, 'E2E TEST LLC', ${`E2E Dome ${run}`},
            'اختبار', ${data.user!.id}, true)`;
  await sql.end();
});

test("owner without MFA is forced to enrol before reaching the dashboard", async ({ page }) => {
  await signIn(page, owner);
  await expect(page).toHaveURL(/\/en\/mfa$/);
  await page.goto("/en/app/staff");
  await expect(page).toHaveURL(/\/en\/mfa$/); // still gated at aal1
  await enrol(page, totps, "owner");
  await expect(page).toHaveURL(/\/en\/app$/);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  // aal2 proof (the "Two-factor verified" badge was removed in the executive dashboard redesign, 67f946b):
  // the sensitive staff page refused at aal1 above now opens.
  await page.goto("/en/app/staff");
  await expect(page).toHaveURL(/\/en\/app\/staff$/);
});

test("owner invites a receptionist", async ({ page }) => {
  await signIn(page, owner);
  await verify(page, totps, "owner");
  await page.goto("/en/app/staff");
  await page.getByRole("button", { name: "Invite staff member" }).click();
  await page.getByLabel("Invitee email").fill(recep.email);
  await page.getByLabel("Role").selectOption("receptionist");
  await page.getByRole("button", { name: "Create invitation" }).click();
  inviteUrl = await page.getByTestId("invite-url").inputValue();
  expect(inviteUrl).toMatch(/\/en\/invite\/[A-Za-z0-9_-]{43}$/);
});

test("receptionist accepts, enrols MFA and is limited by role", async ({ page }) => {
  await page.goto(new URL(inviteUrl).pathname);
  await page.getByLabel("Full name").fill("E2E Receptionist");
  await page.getByLabel("Email").fill(recep.email);
  await page.getByLabel("Password").fill(recep.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Accept invitation" }).click();
  await enrol(page, totps, "recep");
  await expect(page).toHaveURL(/\/en\/app$/);

  // Permission-aware navigation: no Staff / Audit entries for receptionists.
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await expect(nav.getByRole("link", { name: "Overview", exact: true })).toBeVisible(); // "Academy overview" also exists
  await expect(nav.getByRole("link", { name: "Staff", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Audit log" })).toHaveCount(0);

  // Direct navigation is refused server-side.
  await page.goto("/en/app/staff");
  await expect(page).toHaveURL(/\/en\/app\/forbidden$/);
  await page.goto("/en/app/audit");
  await expect(page).toHaveURL(/\/en\/app\/forbidden$/);
});

test("owner sees the audit trail of these changes", async ({ page }) => {
  await signIn(page, owner);
  await verify(page, totps, "owner");
  await page.goto("/en/app/audit");
  await expect(page.getByText("organization_invitations.insert").first()).toBeVisible();
  await expect(page.getByText("organization_members.insert").first()).toBeVisible();
  await expect(page.getByText("auth.signed_in_mfa").first()).toBeVisible();
});

test("owner is notified that the receptionist joined, and can mark it read (D-049)", async ({ page }) => {
  await signIn(page, owner);
  await verify(page, totps, "owner");
  const bell = page.getByTestId("notification-bell");
  await expect(bell).toHaveAccessibleName(/\d+ unread/);

  await bell.click();
  const item = page.getByRole("menuitem", { name: /joined the team/ });
  await expect(item).toBeVisible();
  await page.screenshot({ path: "test-results/notifications-bell.png" });
  await page.keyboard.press("Escape");

  await page.goto("/en/app/notifications");
  await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
  await expect(page.getByText(/joined the team/).first()).toBeVisible();
  await page.screenshot({ path: "test-results/notifications-page.png", fullPage: true });
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(page.getByText("All notifications marked as read.")).toBeVisible();
  await expect(bell).toHaveAccessibleName("Notifications");

  // Preferences round-trip: mute Staff, save, and the box stays unchecked.
  const staffBox = page.getByRole("checkbox", { name: "Show Staff notifications in-app" });
  await staffBox.uncheck();
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByText("Preferences saved.")).toBeVisible();
  await expect(staffBox).not.toBeChecked();
  await staffBox.check();
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/app/notifications")),
    page.getByRole("button", { name: "Save preferences" }).click(),
  ]);
  await page.reload();
  await expect(staffBox).toBeChecked(); // persisted, not just the browser's checkbox state

  await page.goto("/ar/app/notifications");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.screenshot({ path: "test-results/notifications-page-ar.png", fullPage: true });
});

test("shell renders RTL in Arabic and passes axe (AC7)", async ({ page }) => {
  await signIn(page, owner, "ar");
  await verify(page, totps, "owner", "ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const viewport = page.viewportSize()!;
  const sidebar = await page.locator("aside").boundingBox();
  expect(sidebar!.x).toBeGreaterThan(viewport.width / 2); // sidebar sits on the right in RTL
  await page.screenshot({ path: "test-results/shell-ar.png", fullPage: true });

  for (const path of ["/ar/app", "/ar/app/staff", "/ar/app/notifications", "/en/app", "/en/app/audit", "/en/app/notifications"]) {
    await page.goto(path);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    const blocking = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect({ path, violations: blocking.map((v) => `${v.id} → ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`) }).toEqual({ path, violations: [] });
  }
});
