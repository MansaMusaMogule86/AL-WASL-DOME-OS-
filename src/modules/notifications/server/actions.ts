"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { authorize } from "@/lib/auth/actor";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { localeField } from "@/modules/authentication/schemas";
import { NOTIFICATION_CATEGORIES } from "../catalogue";
import { markNotifications, setPreference } from "./queries";

/** Only our own query string comes back (filter/category), so redirects never carry arbitrary input. */
const backQuery = z
  .string()
  .regex(/^(filter=(all|unread))?(&?category=[a-z]+)?$/)
  .catch("");

function back(locale: string, query: string, status: string): never {
  revalidatePath(`/${locale}/app/notifications`);
  const q = [query, status].filter(Boolean).join("&");
  redirect(`/${locale}/app/notifications${q ? `?${q}` : ""}`);
}

export async function markNotificationAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const actor = await authorize(locale, "dashboard.access");
  const query = backQuery.parse(form.get("back") ?? "");
  const p = z
    .object({ id: z.string().uuid(), read: z.enum(["1", "0"]) })
    .safeParse({ id: form.get("id"), read: form.get("read") });
  if (!p.success) back(locale, query, "error=validation");
  if (!(await checkRateLimit("mutation", actor.userId))) back(locale, query, "error=rateLimited");
  let status = "";
  try {
    await markNotifications(actor, { ids: [p.data!.id], read: p.data!.read === "1" });
  } catch {
    status = "error=generic";
  }
  back(locale, query, status);
}

export async function markAllReadAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const actor = await authorize(locale, "dashboard.access");
  const query = backQuery.parse(form.get("back") ?? "");
  if (!(await checkRateLimit("mutation", actor.userId))) back(locale, query, "error=rateLimited");
  let status = "ok=allRead";
  try {
    await markNotifications(actor, { all: true, read: true });
  } catch {
    status = "error=generic";
  }
  back(locale, query, status);
}

/** One form posts every category; an unchecked box means "muted". */
export async function savePreferencesAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const actor = await authorize(locale, "dashboard.access");
  if (!(await checkRateLimit("mutation", actor.userId))) back(locale, "", "error=rateLimited");
  let status = "ok=prefsSaved";
  try {
    for (const c of NOTIFICATION_CATEGORIES) await setPreference(actor, c, form.get(`pref_${c}`) === "on");
  } catch {
    status = "error=generic";
  }
  back(locale, "", status);
}
