/**
 * Layout regression across every live page (real Supabase, DEMO layout): no horizontal page scroll at desktop (1440)
 * or phone (390) width, and on desktop the sidebar column reaches the bottom of the page (no empty strip under it).
 */
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { LIVE_NAV_ITEMS } from "../../src/components/dashboard/nav";
import { applyFacilityConfig, demoFacilityConfig, facilityConfigSchema } from "../../src/modules/facilities/config";
import { enrolMfa, signIn, TotpBook } from "./support/staff";

const enabled = process.env.E2E_SUPABASE === "1";
test.skip(!enabled, "requires a running Supabase stack");
test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

const run = randomBytes(4).toString("hex");
const owner = { email: `ly-owner-${run}@example.com`, password: `Owner-${randomBytes(6).toString("hex")}A1` };
const totps = new TotpBook();
let page: Page;
const paths = [...new Set(LIVE_NAV_ITEMS.map((i) => i.path))];

test.beforeAll(async ({ browser }) => {
  if (!enabled) return;
  const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }).auth.admin;
  const o = await admin.createUser({ email: owner.email, password: owner.password, email_confirm: true });
  if (o.error) throw o.error;
  const sql = postgres(process.env.ADMIN_DATABASE_URL!, { max: 1, onnotice: () => {} });
  const slug = `e2e-ly-${run}`;
  await sql`select app_private.bootstrap_organization(${slug}, 'E2E TEST LLC', ${`E2E Layout ${run}`}, 'اختبار التخطيط', ${o.data.user!.id}, true)`;
  await applyFacilityConfig(sql, facilityConfigSchema.parse(demoFacilityConfig(slug)));
  await sql.end();
  page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await signIn(page, owner);
  await enrolMfa(page, totps, "owner");
  await expect(page).toHaveURL(/\/en\/app$/);
});

async function measure() {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const col = document.querySelector<HTMLElement>("[data-testid='sidebar-column']");
    return {
      overflowX: doc.scrollWidth - window.innerWidth,
      pageHeight: doc.scrollHeight,
      sidebarBottom: col && getComputedStyle(col).display !== "contents" ? col.getBoundingClientRect().bottom + window.scrollY : null,
      // The menu scrolls inside the sidebar instead of spilling out of it.
      navSpill: (() => {
        const nav = document.querySelector<HTMLElement>("aside nav");
        const aside = document.querySelector<HTMLElement>("aside");
        return nav && aside ? Math.round(nav.getBoundingClientRect().bottom - aside.getBoundingClientRect().bottom) : 0;
      })(),
    };
  });
}

test("desktop 1440: no sideways scroll and the sidebar column spans the whole page", async () => {
  const problems: string[] = [];
  for (const p of paths) {
    await page.goto(`/en${p}`);
    const m = await measure();
    if (m.overflowX > 1) problems.push(`${p}: horizontal overflow ${m.overflowX}px`);
    if (m.sidebarBottom === null || m.sidebarBottom < m.pageHeight - 1) problems.push(`${p}: sidebar ends at ${m.sidebarBottom} of ${m.pageHeight}`);
    if (m.navSpill > 1) problems.push(`${p}: menu spills ${m.navSpill}px out of the sidebar`);
  }
  await page.goto("/en/app/customers");
  await page.screenshot({ path: "test-results/layout-customers-1440.png", fullPage: true });
  expect(problems).toEqual([]);
});

test("phone 390 and Arabic: no sideways page scroll", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  const problems: string[] = [];
  for (const locale of ["en", "ar"]) {
    for (const p of paths) {
      await page.goto(`/${locale}${p}`);
      const m = await measure();
      if (m.overflowX > 1) problems.push(`${locale}${p}: horizontal overflow ${m.overflowX}px`);
    }
  }
  expect(problems).toEqual([]);
});
