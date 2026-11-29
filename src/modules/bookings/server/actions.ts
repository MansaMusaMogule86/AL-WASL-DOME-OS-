"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { authorize } from "@/lib/auth/actor";
import { parseBusinessDate, zonedTimeToInstant } from "@/lib/dates";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { localeField } from "@/modules/authentication/schemas";
import { errorKey } from "../errors";
import { cancelRecurringSeries, createBlock, createRecurring, moveBooking, transitionBooking } from "./service";

/**
 * Server actions for the operations pages (reservations, blocks, recurring, check-in). Every action re-authorizes,
 * rate-limits, validates on the server and delegates to the canonical SQL functions; it redirects back with
 * `?ok=` / `?error=` translation keys only, never database text (CLAUDE.md). Permissions are enforced again in SQL.
 */
const uuid = z.uuid();
const reason = z.string().trim().min(3).max(500);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const date = z.string().refine((v) => {
  try {
    parseBusinessDate(v);
    return true;
  } catch {
    return false;
  }
});

const SAFE_PATH = /^app\/(reservations(\/[0-9a-f-]{36})?|blocks|recurring|check-in)(\?[A-Za-z0-9=&_.:+%-]*)?$/; // ?date=… for check-in

function back(locale: string, path: string, status: { ok?: string; error?: string }): never {
  const safe = SAFE_PATH.test(path) ? path : "app/reservations";
  const [p, q = ""] = safe.split("?");
  const qs = new URLSearchParams(q);
  for (const k of ["ok", "error"]) qs.delete(k);
  for (const [k, v] of Object.entries(status)) if (v) qs.set(k, v);
  revalidatePath(`/${locale}/app`, "layout");
  redirect(`/${locale}/${p}${qs.size ? `?${qs}` : ""}`);
}

async function guard(form: FormData, permission: Parameters<typeof authorize>[1]) {
  const locale = localeField.parse(form.get("locale"));
  const actor = await authorize(locale, permission);
  const ret = String(form.get("back") ?? "app/reservations");
  if (!(await checkRateLimit("mutation", actor.userId))) back(locale, ret, { error: "rateLimited" });
  return { locale, actor, ret };
}

const instant = (d: string, t: string) => zonedTimeToInstant(parseBusinessDate(d), t).toISOString();
const idemKey = z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/);

// -------------------------------------------------------------------- blocks
export async function createBlockAction(form: FormData) {
  const { locale, actor, ret } = await guard(form, "operations.blocks");
  const p = z
    .object({ resourceId: uuid, date, startTime: hhmm, endTime: hhmm, reason, key: idemKey })
    .safeParse(Object.fromEntries(form));
  if (!p.success || p.data.endTime <= p.data.startTime) back(locale, ret, { error: "validation" });
  const b = p.data!;
  try {
    await createBlock(
      actor,
      { resourceId: b.resourceId, start: instant(b.date, b.startTime), end: instant(b.date, b.endTime), reason: b.reason },
      b.key,
    );
  } catch (e) {
    back(locale, ret, { error: errorKey(e) });
  }
  back(locale, "app/blocks", { ok: "blockCreated" });
}

export async function releaseBlockAction(form: FormData) {
  const { locale, actor, ret } = await guard(form, "bookings.cancel");
  const p = z.object({ id: uuid, reason }).safeParse(Object.fromEntries(form));
  if (!p.success) back(locale, ret, { error: "reasonRequired" });
  try {
    await transitionBooking(actor, p.data!.id, "cancelled", p.data!.reason);
  } catch (e) {
    back(locale, ret, { error: errorKey(e) });
  }
  back(locale, "app/blocks", { ok: "blockReleased" });
}

// -------------------------------------------------------------- reservations
const TRANSITIONS = ["confirmed", "cancelled", "checked_in", "completed", "no_show"] as const;

/** Status change. SQL decides whether the transition is legal and which permission it needs. */
export async function transitionReservationAction(form: FormData) {
  const { locale, actor, ret } = await guard(form, "bookings.read");
  const p = z
    .object({ id: uuid, to: z.enum(TRANSITIONS), reason: z.string().trim().max(500).optional() })
    .safeParse(Object.fromEntries(form));
  if (!p.success) back(locale, ret, { error: "validation" });
  const { id, to } = p.data!;
  const why = p.data!.reason || undefined;
  if (to === "cancelled" && (!why || why.length < 3)) back(locale, ret, { error: "reasonRequired" });
  try {
    await transitionBooking(actor, id, to, why);
  } catch (e) {
    back(locale, ret, { error: errorKey(e) });
  }
  back(locale, ret, { ok: `status_${to}` });
}

export async function moveReservationAction(form: FormData) {
  const { locale, actor, ret } = await guard(form, "bookings.modify");
  const p = z.object({ id: uuid, date, startTime: hhmm, endTime: hhmm, reason }).safeParse(Object.fromEntries(form));
  if (!p.success || p.data.endTime <= p.data.startTime) back(locale, ret, { error: "validation" });
  const b = p.data!;
  let target: string | undefined;
  try {
    target = (await moveBooking(actor, b.id, instant(b.date, b.startTime), instant(b.date, b.endTime), b.reason))?.id;
  } catch (e) {
    back(locale, ret, { error: errorKey(e) });
  }
  back(locale, target ? `app/reservations/${target}` : "app/reservations", { ok: "moved" });
}

/** Reverse a check-in (checked_in → confirmed). Manager-level (bookings.override); a reason is mandatory. */
export async function reverseCheckInAction(form: FormData) {
  const { locale, actor, ret } = await guard(form, "bookings.override");
  const p = z.object({ id: uuid, reason }).safeParse(Object.fromEntries(form));
  if (!p.success) back(locale, ret, { error: "reasonRequired" });
  try {
    await transitionBooking(actor, p.data!.id, "confirmed", p.data!.reason);
  } catch (e) {
    back(locale, ret, { error: errorKey(e) });
  }
  back(locale, ret, { ok: "checkInReversed" });
}

// ----------------------------------------------------------------- recurring
/** Cancel the not-yet-started occurrences of a series (past occurrences and price snapshots are untouched). */
export async function cancelSeriesAction(form: FormData) {
  const { locale, actor, ret } = await guard(form, "bookings.recurring");
  const p = z.object({ id: uuid, reason }).safeParse(Object.fromEntries(form));
  if (!p.success) back(locale, ret, { error: "reasonRequired" });
  try {
    await cancelRecurringSeries(actor, p.data!.id, p.data!.reason);
  } catch (e) {
    back(locale, ret, { error: errorKey(e) });
  }
  back(locale, "app/recurring", { ok: "seriesCancelled" });
}

export async function createRecurringAction(form: FormData) {
  const { locale, actor, ret } = await guard(form, "bookings.recurring");
  const p = z
    .object({
      resourceId: uuid,
      weekday: z.coerce.number().int().min(1).max(7),
      startTime: hhmm,
      durationMinutes: z.coerce.number().int().min(15).max(600),
      from: date,
      to: date,
      intervalWeeks: z.coerce.number().int().min(1).max(4),
      kind: z.enum(["customer", "academy", "internal"]),
      contactName: z.string().trim().max(120).optional(),
      skipConflicts: z.string().optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) back(locale, ret, { error: "validation" });
  const b = p.data!;
  let skipped = 0;
  try {
    const r = await createRecurring(actor, {
      resourceId: b.resourceId,
      weekday: b.weekday,
      startTime: b.startTime,
      durationMinutes: b.durationMinutes,
      from: b.from,
      to: b.to,
      intervalWeeks: b.intervalWeeks,
      kind: b.kind,
      contactName: b.contactName || undefined,
      skipConflicts: b.skipConflicts === "on",
    });
    skipped = r.skipped;
  } catch (e) {
    back(locale, ret, { error: errorKey(e) });
  }
  back(locale, "app/recurring", { ok: skipped > 0 ? "recurringPartial" : "recurringCreated" });
}
