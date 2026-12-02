"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asCurrentUser, authorize } from "@/lib/auth/actor";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { localeField } from "@/modules/authentication/schemas";

const input = z.object({
  bookingSlotMinutes: z.coerce.number().int().refine((n) => [15, 30, 60].includes(n)),
  holdTtlSeconds: z.coerce.number().int().min(60).max(3600),
  localeDefault: z.enum(["en", "ar"]),
  invoicePrefix: z.string().trim().regex(/^[A-Z0-9-]{1,12}$/),
  receiptPrefix: z.string().trim().regex(/^[A-Z0-9-]{1,12}$/),
});

/**
 * Business settings update. RLS lets only organization.settings holders update their own row, and the audit trigger on
 * organization_settings records old/new values in the same transaction.
 */
export async function saveSettingsAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const actor = await authorize(locale, "organization.settings");
  const go = (status: string): never => {
    revalidatePath(`/${locale}/app/settings`);
    redirect(`/${locale}/app/settings?${status}`);
  };
  if (!(await checkRateLimit("mutation", actor.userId))) go("error=rateLimited");
  const p = input.safeParse(Object.fromEntries(form));
  if (!p.success) go("error=validation");
  const s = p.data!;
  let outcome = "ok=saved";
  try {
    const rows = (await asCurrentUser(actor.claims, async (tx) =>
      tx.execute(sql`update app.organization_settings
                        set booking_slot_minutes = ${s.bookingSlotMinutes}, hold_ttl_seconds = ${s.holdTtlSeconds},
                            locale_default = ${s.localeDefault}, invoice_prefix = ${s.invoicePrefix}, receipt_prefix = ${s.receiptPrefix}
                      where organization_id = ${actor.organization.organizationId}::uuid returning organization_id`),
    )) as unknown as unknown[];
    if (rows.length === 0) outcome = "error=forbidden";
  } catch {
    outcome = "error=generic";
  }
  go(outcome); // redirect() throws, so it must stay outside the try/catch
}

const portalInput = z.object({
  enabled: z.preprocess((v) => v === "on", z.boolean()),
  bookingDays: z.coerce.number().int().min(1).max(90),
  maxActive: z.coerce.number().int().min(1).max(20),
  cancelHours: z.coerce.number().int().min(0).max(168),
  welcomeEn: z.string().max(500).optional(),
  welcomeAr: z.string().max(500).optional(),
  onlinePayment: z.enum(["off", "optional", "required"]).default("off"),
});

/** D-064: customer portal switch and limits (organization.settings; audited). */
export async function savePortalSettingsAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const actor = await authorize(locale, "organization.settings");
  const go = (status: string): never => {
    revalidatePath(`/${locale}/app/settings`);
    redirect(`/${locale}/app/settings?${status}`);
  };
  if (!(await checkRateLimit("mutation", actor.userId))) go("error=rateLimited");
  const p = portalInput.safeParse(Object.fromEntries(form));
  if (!p.success) go("error=validation");
  const s = p.data!;
  let outcome = "ok=saved";
  try {
    await asCurrentUser(actor.claims, (tx) => tx.execute(sql`select app.set_portal_settings(${actor.organization.organizationId}::uuid, ${s.enabled},
      ${s.bookingDays}, ${s.maxActive}, ${s.cancelHours}, ${s.welcomeEn ?? null}, ${s.welcomeAr ?? null}, ${s.onlinePayment})`));
  } catch {
    outcome = "error=generic";
  }
  go(outcome);
}

/** D-064: which pitches customers may book online (facilities.manage; RLS re-checks, audited by the facilities trigger). */
export async function saveOnlineResourcesAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const actor = await authorize(locale, "facilities.manage");
  const go = (status: string): never => {
    revalidatePath(`/${locale}/app/settings`);
    redirect(`/${locale}/app/settings?${status}`);
  };
  if (!(await checkRateLimit("mutation", actor.userId))) go("error=rateLimited");
  const ids = form.getAll("online").map(String).filter((v) => /^[0-9a-f-]{36}$/.test(v));
  let outcome = "ok=saved";
  try {
    await asCurrentUser(actor.claims, (tx) => tx.execute(sql`update app.facility_resources
      set is_online_bookable = (id = any(${`{${ids.join(",")}}`}::uuid[]))
      where organization_id = ${actor.organization.organizationId}::uuid
        and is_online_bookable is distinct from (id = any(${`{${ids.join(",")}}`}::uuid[]))`));
  } catch {
    outcome = "error=generic";
  }
  go(outcome);
}
