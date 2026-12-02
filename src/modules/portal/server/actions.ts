"use server";

import { sql } from "drizzle-orm";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asCurrentUser, getVerifiedClaims } from "@/lib/auth/actor";
import { parseBusinessDate, zonedTimeToInstant } from "@/lib/dates";
import { checkRateLimit, clientIp } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { localeField } from "@/modules/authentication/schemas";
import { errorKey } from "@/modules/bookings/errors";
import { serverEnv } from "@/config/env.server";
import { siteUrl } from "@/lib/site";
import { createCheckoutSession, stripeConfig } from "@/modules/payments/stripe";
import { requireCustomer, requirePortalUser, type CustomerActor } from "./auth";
import { portalPaymentMode } from "./queries";
import { sendPortalConfirmation } from "@/modules/messaging/server/send";

/** D-064 customer portal actions: Zod-validated, every rule re-checked in SQL (app.portal_*). Return translation keys only. */
const phone = z.string().trim().transform((v) => v.replace(/[\s-]/g, "")).pipe(z.string().regex(/^\+[1-9][0-9]{6,14}$/));
const checkbox = z.preprocess((v) => v === "on" || v === "1", z.boolean());
const SAFE = /^account(\/(book|bookings|invoices|profile|join))?$/;

function back(locale: string, path: string, status: Record<string, string>): never {
  const [p, query = ""] = path.split("?");
  const qs = new URLSearchParams(query);
  for (const [k, v] of Object.entries(status)) qs.set(k, v);
  revalidatePath(`/${locale}/account`, "layout");
  redirect(`/${locale}/${SAFE.test(p ?? "") ? p : "account"}?${qs}`);
}

/** D-065: opens a Stripe Checkout for the open balance of the customer's booking and returns its URL (null on failure). */
async function startCheckout(c: CustomerActor, locale: "en" | "ar", bookingId: string): Promise<string | null> {
  const cfg = stripeConfig(serverEnv());
  if (!cfg) return null;
  const exec = async (q: ReturnType<typeof sql>) => (await asCurrentUser(c.claims, (tx) => tx.execute(q))) as unknown as Record<string, unknown>[];
  const [p] = await exec(sql`select * from app.portal_pay_start(${bookingId}::uuid)`);
  if (!p) return null;
  const id = String(p.online_payment_id);
  try {
    const base = siteUrl().origin;
    const session = await createCheckoutSession(cfg, {
      idempotencyKey: `alwasl-${id}`, amountMinor: BigInt(String(p.amount_minor)), currency: String(p.currency),
      name: `Booking ${String(p.reference)}`, description: `${String(p.resource_en)} — ${new Date(String(p.starts_at)).toISOString().slice(0, 16).replace("T", " ")} UTC`,
      email: (p.email as string | null) ?? null, locale,
      successUrl: `${base}/${locale}/account/bookings?ok=paid`, cancelUrl: `${base}/${locale}/account/bookings?error=paymentCancelled`,
      expiresAt: new Date(Date.now() + 31 * 60_000),
      metadata: { online_payment_id: id, booking_reference: String(p.reference) },
    });
    await exec(sql`select app.portal_pay_attach(${id}::uuid, ${session.id}, ${session.url}, ${session.expiresAt.toISOString()}::timestamptz)`);
    return session.url;
  } catch (e) {
    console.error("[stripe] checkout failed", (e as Error).message);
    await exec(sql`select app.portal_pay_failed(${id}::uuid)`).catch(() => {});
    return null;
  }
}

export async function portalAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const op = String(form.get("op") ?? "");
  const ret = String(form.get("back") ?? "account");
  const claims = await getVerifiedClaims();
  if (!claims) redirect(`/${locale}/sign-in?next=/${locale}/account`);
  if (!(await checkRateLimit("mutation", claims.sub))) back(locale, ret, { error: "rateLimited" });
  const exec = (q: ReturnType<typeof sql>) => asCurrentUser(claims, (tx) => tx.execute(q));
  try {
    if (op === "join") {
      const d = z.object({ org: z.uuid(), fullName: z.string().trim().min(2).max(120), phone, consent: checkbox }).safeParse(Object.fromEntries(form));
      if (!d.success) back(locale, "account/join", { error: "validation" });
      const { venues } = await requirePortalUser(locale);
      if (!venues.some((v) => v.organizationId === d.data.org)) back(locale, "account/join", { error: "forbidden" });
      await exec(sql`select app.portal_join(${d.data.org}::uuid, ${d.data.fullName}, ${d.data.phone}, ${d.data.consent})`);
      back(locale, "account", { ok: "joined" });
    }
    const c = await requireCustomer(locale);
    const org = c.venue.organizationId;
    if (op === "profile") {
      const d = z.object({ fullName: z.string().trim().min(2).max(120), phone, consent: checkbox }).safeParse(Object.fromEntries(form));
      if (!d.success) back(locale, "account/profile", { error: "validation" });
      await exec(sql`select app.portal_update_me(${org}::uuid, ${d.data.fullName}, ${d.data.phone}, ${d.data.consent})`);
      back(locale, "account/profile", { ok: "saved" });
    }
    if (op === "book") {
      const d = z.object({ resource: z.uuid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        minutes: z.coerce.number().int().min(15).max(720), key: z.string().min(8).max(128), notes: z.string().max(500).optional() }).safeParse(Object.fromEntries(form));
      const retBook = `account/book?resource=${encodeURIComponent(String(form.get("resource") ?? ""))}&date=${encodeURIComponent(String(form.get("date") ?? ""))}`;
      if (!d.success) back(locale, retBook, { error: "validation" });
      const start = zonedTimeToInstant(parseBusinessDate(d.data.date), d.data.start);
      const end = new Date(start.getTime() + d.data.minutes * 60_000);
      const mode = await portalPaymentMode(c);
      const payFirst = mode === "required";
      if (payFirst && !stripeConfig(serverEnv())) back(locale, retBook, { error: "paymentUnavailable" });
      let bookingId = "";
      try {
        const rows = (await exec(sql`select app.${sql.raw(payFirst ? "portal_book_online" : "portal_book")}(${d.data.resource}::uuid,
          ${start.toISOString()}::timestamptz, ${end.toISOString()}::timestamptz, ${d.data.key}, ${d.data.notes ?? null}) as id`)) as unknown as { id: string }[];
        bookingId = String(rows[0]?.id ?? "");
      } catch (e) {
        back(locale, retBook, { error: errorKey(e) });
      }
      if (payFirst) {
        const url = await startCheckout(c, locale, bookingId);
        if (url) redirect(url);
        back(locale, "account/bookings", { error: "paymentUnavailable" });
      }
      await sendPortalConfirmation(c, bookingId, locale);   // D-066: best effort, only when switched on
      back(locale, "account/bookings", { ok: "booked" });
    }
    if (op === "pay") {
      const d = z.object({ booking: z.uuid() }).safeParse(Object.fromEntries(form));
      if (!d.success) back(locale, "account/bookings", { error: "validation" });
      let url: string | null = null;
      try {
        url = await startCheckout(c, locale, d.data.booking);
      } catch (e) {
        back(locale, "account/bookings", { error: errorKey(e) });
      }
      if (url) redirect(url);
      back(locale, "account/bookings", { error: "paymentUnavailable" });
    }
    if (op === "cancel") {
      const d = z.object({ booking: z.uuid(), reason: z.string().trim().max(300).optional() }).safeParse(Object.fromEntries(form));
      if (!d.success) back(locale, "account/bookings", { error: "validation" });
      await exec(sql`select app.portal_cancel(${d.data.booking}::uuid, ${d.data.reason || "Cancelled by the customer online"})`);
      back(locale, "account/bookings", { ok: "cancelled" });
    }
    back(locale, ret, { error: "validation" });
  } catch (e) {
    if ((e as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw e;
    back(locale, ret, { error: errorKey(e) });
  }
}

/** Customer account creation (Supabase Auth). Joining the venue happens on /account/join after sign-in. */
export async function customerSignUpAction(_prev: { error?: string; ok?: boolean }, form: FormData): Promise<{ error?: string; ok?: boolean }> {
  const d = z.object({ locale: localeField, fullName: z.string().trim().min(2).max(120), email: z.email().max(254),
    password: z.string().min(10).max(128) }).safeParse(Object.fromEntries(form));
  if (!d.success) return { error: "invalid" };
  if (!(await checkRateLimit("invite-accept", clientIp(await headers())))) return { error: "rateLimited" };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email: d.data.email.toLowerCase(), password: d.data.password,
    options: { data: { full_name: d.data.fullName, locale: d.data.locale } },
  });
  if (error) {
    const code = error.code === "weak_password" ? "weakPassword" : error.code === "email_address_invalid" ? "invalidEmail"
      : error.status === 429 || error.code === "over_email_send_rate_limit" ? "rateLimited" : "genericError";
    return { error: code };
  }
  if (!data.session) return { ok: true };   // e-mail confirmation required
  redirect(`/${d.data.locale}/account/join`);
}
