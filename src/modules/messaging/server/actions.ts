"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asCurrentUser, authorize } from "@/lib/auth/actor";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { localeField } from "@/modules/authentication/schemas";
import { errorKey } from "@/modules/bookings/errors";
import { sendLogged } from "./send";

const SAFE = /^app\/marketing\/(whatsapp|inbox|campaigns|automations)(\/[0-9a-f-]{36})?(\?[a-zA-Z0-9=&_%.+@-]*)?$/;

function back(locale: string, target: string, status: Record<string, string>): never {
  const safe = SAFE.test(target) ? target : "app/marketing/whatsapp";
  const [path, query = ""] = safe.split("?");
  const qs = new URLSearchParams(query);
  for (const k of ["ok", "error", "sendError"]) qs.delete(k);
  for (const [k, v] of Object.entries(status)) qs.set(k, v);
  revalidatePath(`/${locale}/app`, "layout");
  redirect(`/${locale}/${path}?${qs}`);
}

/** D-066: send a logged outbound message through the venue's provider (communications.manage; re-checked in SQL). */
export async function sendMessageAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const actor = await authorize(locale, "communications.manage");
  const ret = String(form.get("back") ?? "app/marketing/whatsapp");
  const id = z.uuid().safeParse(form.get("communicationId"));
  if (!id.success) back(locale, ret, { error: "validation" });
  if (!(await checkRateLimit("mutation", actor.userId))) back(locale, ret, { error: "rateLimited" });
  let status: Record<string, string>;
  try {
    const r = await sendLogged(actor, id.data!);
    status = r.ok ? { ok: "messageSent" } : { error: "sendFailed", sendError: (r.error ?? "").slice(0, 200) };
  } catch (e) {
    status = { error: errorKey(e) };
  }
  back(locale, ret, status);
}

/** D-066: provider switches (organization.settings). */
export async function saveDeliverySettingsAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const actor = await authorize(locale, "organization.settings");
  const d = z.object({
    email: z.preprocess((v) => v === "on", z.boolean()), whatsapp: z.preprocess((v) => v === "on", z.boolean()),
    confirmations: z.preprocess((v) => v === "on", z.boolean()),
    template: z.string().trim().regex(/^([a-z0-9_]{1,512})?$/).optional(), templateLang: z.string().trim().regex(/^([a-z]{2}(_[A-Z]{2})?)?$/).optional(),
  }).safeParse(Object.fromEntries(form));
  let outcome = "ok=saved";
  if (!d.success) outcome = "error=validation";
  else {
    try {
      await asCurrentUser(actor.claims, (tx) => tx.execute(sql`select app.set_delivery_settings(${actor.organization.organizationId}::uuid,
        ${d.data.email}, ${d.data.whatsapp}, ${d.data.confirmations}, ${d.data.template ?? null}, ${d.data.templateLang ?? "en"})`));
    } catch {
      outcome = "error=generic";
    }
  }
  revalidatePath(`/${locale}/app/settings`);
  redirect(`/${locale}/app/settings?${outcome}`);
}
