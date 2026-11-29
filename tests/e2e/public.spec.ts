/**
 * Public / unauthenticated behaviour. Runs without an auth backend.
 * AC5 (unauthenticated part), AC7 (RTL + accessibility), security headers.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("locale negotiation", () => {
  test("/ redirects by Accept-Language straight to sign-in (no landing page)", async ({ browser }) => {
    // The browser derives Accept-Language from its locale setting.
    for (const [locale, expected] of [
      ["ar-AE", "/ar/sign-in"],
      ["en-GB", "/en/sign-in"],
      ["fr-FR", "/en/sign-in"],
    ] as const) {
      const ctx = await browser.newContext({ locale });
      const page = await ctx.newPage();
      await page.goto("/");
      expect(new URL(page.url()).pathname).toBe(expected);
      await ctx.close();
    }
  });

  test("/en and /ar open their localized sign-in for visitors", async ({ page }) => {
    for (const locale of ["en", "ar"] as const) {
      await page.goto(`/${locale}`);
      expect(new URL(page.url()).pathname).toBe(`/${locale}/sign-in`);
      await expect(page.locator('img[src*="og-image"]')).toBeVisible();
    }
  });
});

test.describe("Arabic RTL and English LTR", () => {
  test("sign-in renders RTL in Arabic with Arabic copy", async ({ page }) => {
    await page.goto("/ar/sign-in");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.getByRole("heading", { name: "مرحباً بعودتك" })).toBeVisible();
    // Logical layout: the heading TEXT hugs the right edge of its card in RTL.
    const { textLeft, textRight, cardLeft, cardRight } = await page.evaluate(() => {
      const h = document.querySelector("h1")!;
      const range = document.createRange();
      range.selectNodeContents(h);
      const text = range.getBoundingClientRect();
      const card = document.querySelector("[data-testid=auth-card]")!.getBoundingClientRect();
      return { textLeft: text.left, textRight: text.right, cardLeft: card.left, cardRight: card.right };
    });
    expect(cardRight - textRight).toBeLessThan(textLeft - cardLeft);
    await page.screenshot({ path: "test-results/sign-in-ar.png", fullPage: true });
  });

  test("language switch preserves the path", async ({ page }) => {
    await page.goto("/en/sign-in");
    await page.getByRole("link", { name: "العربية" }).click();
    await expect(page).toHaveURL(/\/ar\/sign-in$/);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  });
});

test.describe("access control without a session (AC5)", () => {
  for (const path of ["/en/app", "/en/app/staff", "/ar/app/audit", "/en/mfa"]) {
    test(`${path} redirects to sign-in`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/(en|ar)\/sign-in$/);
    });
  }
});

test.describe("security headers", () => {
  test("CSP nonce is applied to every script; framing is denied", async ({ request, page }) => {
    const res = await request.get("/en/sign-in");
    const csp = res.headers()["content-security-policy"]!;
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(res.headers()["x-frame-options"]).toBe("DENY");
    expect(res.headers()["x-content-type-options"]).toBe("nosniff");
    expect(res.headers()["x-request-id"]).toBeTruthy();

    const violations: string[] = [];
    page.on("console", (m) => {
      if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
    });
    await page.goto("/en/sign-in");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
    const nonces = await page.$$eval("script", (s) => s.map((x) => x.nonce || x.getAttribute("nonce") || ""));
    expect(nonces.length).toBeGreaterThan(0);
    expect(nonces.every((n) => n.length > 0)).toBe(true);
    expect(violations).toEqual([]);
  });
});

test.describe("accessibility (axe, WCAG 2.2 AA)", () => {
  for (const path of ["/en", "/ar", "/en/sign-in", "/ar/sign-in", "/en/reset-password", "/ar/reset-password"]) {
    test(`${path} has no serious or critical violations`, async ({ page }) => {
      await page.goto(path);
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      const blocking = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(blocking.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
    });
  }
});
