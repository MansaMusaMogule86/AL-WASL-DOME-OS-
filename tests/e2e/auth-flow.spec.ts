/**
 * Full staff journey against a REAL Supabase stack (AC5, AC7 shell).
 * Requires: E2E_SUPABASE=1, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (test
 * harness only, to create the first user), ADMIN_DATABASE_URL (bootstrap).
 * Runs in CI job `supabase-e2e`; skipped elsewhere and reported as skipped.
 */
import { randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { totp } from "./support/totp";

const enabled = process.env.E2E_SUPABASE === "1";
test.skip(!enabled, "requires a running Supabase stack (CI job supabase-e2e)");
test.describe.configure({ mode: "serial" });
// A fresh (non-replayed) TOTP may take up to one 30 s window.
test.setTimeout(90_000);

const run = randomBytes(4).toString("hex");
const owner = { email: `owner-${run}@example.com`, password: `Owner-${randomBytes(6).toString("hex")}A1` };
const recep = { email: `recep-${run}@example.com`, password: `Recep-${randomBytes(6).toString("hex")}A1` };
const secrets: Record<string, string> = {};
let inviteUrl = "";
const lastCode: Record<string, string> = {};

/** Never submit the same TOTP twice (servers may reject replays): wait for the next window. */
async function freshCode(key: string): Promise<string> {
  let code = totp(secrets[key]!);
  while (code === lastCode[key]) {
    await new Promise((r) => setTimeout(r, 1000));
    code = totp(secrets[key]!);
  }
  lastCode[key] = code;
  return code;
}

async function signIn(page: Page, who: { email: string; password: string }, locale = "en") {
  await page.goto(`/${locale}/sign-in`);
  await page.getByLabel(locale === "en" ? "Email" : "البريد الإلكتروني").fill(who.email);
  await page.getByLabel(locale === "en" ? "Password" : "كلمة المرور").fill(who.password);
  await page.getByRole("button", { name: locale === "en" ? "Sign in" : "تسجيل الدخول" }).click();
}

/** Second sign-in: verify with an existing factor and WAIT for the aal2 redirect. */
async function verifyMfa(page: Page, key: string, locale: "en" | "ar" = "en") {
  await expect(page).toHaveURL(new RegExp(`/${locale}/mfa$`));
  await page.getByLabel(locale === "en" ? "6-digit code" : "رمز من 6 أرقام").fill(await freshCode(key));
  await page.getByRole("button", { name: locale === "en" ? "Verify" : "تحقق" }).click();
  await expect(page).toHaveURL(new RegExp(`/${locale}/app$`));
}

async function enrolMfa(page: Page, key: string) {
  await expect(page).toHaveURL(/\/en\/mfa$/);
  await page.getByRole("button", { name: "Show QR code" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  secrets[key] = secret;
  await page.getByLabel("6-digit code").fill(await freshCode(key));
  await page.getByRole("button", { name: "Verify" }).click();
}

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
  await enrolMfa(page, "owner");
  await expect(page).toHaveURL(/\/en\/app$/);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByText("Verified")).toBeVisible();
});

test("owner invites a receptionist", async ({ page }) => {
  await signIn(page, owner);
  await verifyMfa(page, "owner");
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
  await enrolMfa(page, "recep");
  await expect(page).toHaveURL(/\/en\/app$/);

  // Permission-aware navigation: no Staff / Audit entries for receptionists.
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await expect(nav.getByRole("link", { name: "Overview" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Staff" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Audit log" })).toHaveCount(0);

  // Direct navigation is refused server-side.
  await page.goto("/en/app/staff");
  await expect(page).toHaveURL(/\/en\/app\/forbidden$/);
  await page.goto("/en/app/audit");
  await expect(page).toHaveURL(/\/en\/app\/forbidden$/);
});

test("owner sees the audit trail of these changes", async ({ page }) => {
  await signIn(page, owner);
  await verifyMfa(page, "owner");
  await page.goto("/en/app/audit");
  await expect(page.getByText("organization_invitations.insert").first()).toBeVisible();
  await expect(page.getByText("organization_members.insert").first()).toBeVisible();
  await expect(page.getByText("auth.signed_in_mfa").first()).toBeVisible();
});

test("shell renders RTL in Arabic and passes axe (AC7)", async ({ page }) => {
  await signIn(page, owner, "ar");
  await verifyMfa(page, "owner", "ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const viewport = page.viewportSize()!;
  const sidebar = await page.locator("aside").boundingBox();
  expect(sidebar!.x).toBeGreaterThan(viewport.width / 2); // sidebar sits on the right in RTL
  await page.screenshot({ path: "test-results/shell-ar.png", fullPage: true });

  for (const path of ["/ar/app", "/ar/app/staff", "/en/app", "/en/app/audit"]) {
    await page.goto(path);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    const blocking = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect({ path, violations: blocking.map((v) => v.id) }).toEqual({ path, violations: [] });
  }
});
