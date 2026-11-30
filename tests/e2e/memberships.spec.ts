/**
 * Customers & memberships (D-052) against a REAL Supabase stack: plan → customer → membership → digital card (QR, save)
 * → NFC card link → member desk lookup by tapping (reader types the UID + Enter) → perk use → cancel blocks the card;
 * axe on the pages in English and Arabic.
 */
import { randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { enrolMfa, signIn, TotpBook } from "./support/staff";

const enabled = process.env.E2E_SUPABASE === "1";
test.skip(!enabled, "requires a running Supabase stack");
test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const run = randomBytes(4).toString("hex");
const owner = { email: `mb-owner-${run}@example.com`, password: `Owner-${randomBytes(6).toString("hex")}A1` };
const totps = new TotpBook();
let page: Page;
let customerUrl = "";

test.beforeAll(async ({ browser }) => {
  if (!enabled) return;
  const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }).auth.admin;
  const o = await admin.createUser({ email: owner.email, password: owner.password, email_confirm: true });
  if (o.error) throw o.error;
  const sql = postgres(process.env.ADMIN_DATABASE_URL!, { max: 1, onnotice: () => {} });
  await sql`select app_private.bootstrap_organization(${`e2e-mb-${run}`}, 'E2E TEST LLC', ${`E2E Members ${run}`}, 'اختبار الأعضاء', ${o.data.user!.id}, true)`;
  await sql.end();
  page = await (await browser.newContext()).newPage();
  await signIn(page, owner);
  await enrolMfa(page, totps, "owner");
  await expect(page).toHaveURL(/\/en\/app$/);
});

const ok = (text: RegExp | string) => expect(page.getByText(text).first()).toBeVisible();

test("plan → customer → membership → digital card with QR", async () => {
  await page.goto("/en/app/memberships");
  const plan = page.getByRole("form", { name: "New plan" });
  await plan.getByLabel("Name (English)").fill("E2E Gold");
  await plan.getByLabel("Free pitch hours / month").fill("2");
  await plan.getByLabel("Guest passes / month").fill("4");
  await plan.getByRole("button", { name: "Create plan" }).click();
  await ok("Plan created.");

  await page.goto("/en/app/customers");
  await page.getByLabel("Full name").fill("E2E Sara Member");
  await page.getByLabel("Phone").fill("+971 50 123 4567");
  await page.getByRole("button", { name: "Create customer" }).click();
  await ok("Customer created.");
  customerUrl = page.url().split("?")[0]!;
  await page.getByRole("button", { name: "Issue membership" }).click();
  await ok(/Membership issued/);
  await expect(page.getByText("This month: 2 free hours · 4 guest passes left")).toBeVisible();

  await page.getByRole("link", { name: /Digital card/ }).click();
  const code = (await page.locator("p.font-mono").innerText()).trim();
  expect(code).toMatch(/^M-[A-Z0-9]{8}$/);
  await expect(page.getByRole("img", { name: `QR code for member card ${code}` })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Save image" }).click()]);
  expect(download.suggestedFilename()).toBe(`${code}.png`);
  await page.screenshot({ path: "test-results/members-card.png", fullPage: true });

  // Digital card number at the desk.
  await page.goto("/en/app/memberships");
  await page.getByLabel("Tap the NFC card or type the card number").fill(code.toLowerCase());
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "E2E Sara Member" })).toContainText("Valid");
});

test("NFC card: link, tap at the desk, use a guest pass, cancel blocks the card", async () => {
  await page.goto(customerUrl);
  await page.getByLabel("Tap the card on the reader").fill("04:A1:B2:C3:D4:E5:F6");
  await page.getByRole("button", { name: "Link NFC card" }).click();
  await ok("NFC card linked.");

  await page.goto("/en/app/memberships");
  // A keyboard-mode USB reader types the UID and presses Enter.
  await page.getByLabel("Tap the NFC card or type the card number").pressSequentially("04A1B2C3D4E5F6");
  await page.keyboard.press("Enter");
  const result = page.getByRole("status").filter({ hasText: "E2E Sara Member" });
  await expect(result).toContainText("NFC card");
  await page.getByRole("button", { name: "Use 1 guest pass" }).click();
  await ok("Perk recorded.");
  await expect(page.getByRole("status").filter({ hasText: "E2E Sara Member" })).toContainText("3 guest passes left"); // result stays on screen
  await page.screenshot({ path: "test-results/members-desk.png", fullPage: true });

  await page.goto(customerUrl);
  await expect(page.getByText("This month: 2 free hours · 3 guest passes left")).toBeVisible();
  const cancel = page.getByRole("button", { name: "Cancel membership" });
  await cancel.locator("xpath=..").getByLabel("Reason").fill("E2E moved abroad");
  await cancel.click();
  await ok("Saved.");
  await page.goto("/en/app/memberships?card=04A1B2C3D4E5F6");
  await ok("Card not recognised, or blocked.");
});

test("customer pages pass axe in English and Arabic (RTL)", async () => {
  for (const locale of ["en", "ar"]) {
    for (const p of ["/app/customers", "/app/memberships", customerUrl.replace(/^.*\/(en|ar)/, "")]) {
      await page.goto(`/${locale}${p}`);
      const res = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      const blocking = res.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect({ p, locale, v: blocking.map((v) => `${v.id} → ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`) }).toEqual({ p, locale, v: [] });
    }
  }
  await page.goto(customerUrl.replace("/en/", "/ar/"));
  await page.screenshot({ path: "test-results/members-profile-ar.png", fullPage: true });
});
