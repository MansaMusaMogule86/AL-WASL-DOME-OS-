/** Shared helpers for E2E specs that run against a real Supabase stack. */
import { expect, type Page } from "@playwright/test";
import { totp } from "./totp";

export interface StaffCredentials {
  email: string;
  password: string;
}

/** Per-spec TOTP state: never submit the same code twice (servers may reject replays). */
export class TotpBook {
  private secrets: Record<string, string> = {};
  private last: Record<string, string> = {};

  set(key: string, secret: string) {
    this.secrets[key] = secret;
  }

  async fresh(key: string): Promise<string> {
    let code = totp(this.secrets[key]!);
    while (code === this.last[key]) {
      await new Promise((r) => setTimeout(r, 1000));
      code = totp(this.secrets[key]!);
    }
    this.last[key] = code;
    return code;
  }
}

export async function signIn(page: Page, who: StaffCredentials, locale = "en") {
  await page.goto(`/${locale}/sign-in`);
  await page.getByLabel(locale === "en" ? "Email" : "البريد الإلكتروني").fill(who.email);
  await page.getByLabel(locale === "en" ? "Password" : "كلمة المرور").fill(who.password);
  await page.getByRole("button", { name: locale === "en" ? "Sign in" : "تسجيل الدخول" }).click();
}

/** First sign-in: enrol TOTP and wait for the aal2 dashboard. */
export async function enrolMfa(page: Page, book: TotpBook, key: string) {
  await expect(page).toHaveURL(/\/en\/mfa$/);
  await page.getByRole("button", { name: "Show QR code" }).click();
  book.set(key, (await page.getByTestId("totp-secret").textContent())!.trim());
  await page.getByLabel("6-digit code").fill(await book.fresh(key));
  await page.getByRole("button", { name: "Verify" }).click();
}

/** Later sign-ins: verify with the existing factor and WAIT for the aal2 redirect. */
export async function verifyMfa(page: Page, book: TotpBook, key: string, locale: "en" | "ar" = "en") {
  await expect(page).toHaveURL(new RegExp(`/${locale}/mfa$`));
  await page.getByLabel(locale === "en" ? "6-digit code" : "رمز من 6 أرقام").fill(await book.fresh(key));
  await page.getByRole("button", { name: locale === "en" ? "Verify" : "تحقق" }).click();
  await expect(page).toHaveURL(new RegExp(`/${locale}/app$`));
}
