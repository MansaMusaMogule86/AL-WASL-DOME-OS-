"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asCurrentUser, authorize, type StaffActor } from "@/lib/auth/actor";
import { zonedTimeToInstant, type BusinessDate } from "@/lib/dates";
import { pgIntArray } from "@/lib/pg-array";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { localeField } from "@/modules/authentication/schemas";
import { transitionBooking, moveBooking } from "@/modules/bookings/server/service";
import { contactInput } from "../schemas";
import {
  allocationInput, campInput, CONTRACT_STATUSES, contractInput, opsErrorKey, PEOPLE_ROLES, settingsInput, slotInput, toMinor,
} from "../operations";

/**
 * Server actions for the academy operational set (D-048). Every action re-authorizes, validates on the server and
 * redirects back with `?ok=<key>` or `?error=<key>` — translation keys only, never database text (CLAUDE.md).
 */
const uuid = z.uuid();
const BASE = "app/academies";

async function guard(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const actor = await authorize(locale, "academies.manage");
  if (!(await checkRateLimit("mutation", actor.userId))) back(locale, String(form.get("back") ?? BASE), { error: "rateLimited" });
  return { locale, actor };
}

/** Redirect to a same-app path (validated) with a status key. */
function back(locale: string, path: string, status: { ok?: string; error?: string; fields?: string }): never {
  const safe = /^app\/academies(\/[A-Za-z0-9/_-]*)?(\?[A-Za-z0-9=&_.:-]*)?$/.test(path) ? path : BASE;
  const [p, q = ""] = safe.split("?");
  const qs = new URLSearchParams(q);
  for (const k of ["ok", "error", "fields"]) qs.delete(k);
  for (const [k, v] of Object.entries(status)) if (v) qs.set(k, v);
  revalidatePath(`/${locale}/${BASE}`, "layout");
  redirect(`/${locale}/${p}${qs.size ? `?${qs}` : ""}`);
}
const fieldsOf = (issues: { path: PropertyKey[] }[]) => [...new Set(issues.map((i) => String(i.path[0] ?? "form")))].join(",");
const exec = (actor: StaffActor, q: ReturnType<typeof sql>, reason?: string) =>
  asCurrentUser(actor.claims, async (tx) => (await tx.execute(q)) as unknown as Record<string, unknown>[], reason);

// ----------------------------------------------------------------- contracts
export async function saveContractAction(form: FormData) {
  const { locale, actor } = await guard(form);
  const id = form.get("id") ? uuid.safeParse(form.get("id")) : null;
  const ret = id?.success ? `${BASE}/contracts/${id.data}` : `${BASE}/contracts/new`;
  const parsed = contractInput.safeParse(Object.fromEntries(form));
  if (!parsed.success || (id && !id.success)) back(locale, ret, { error: "validation", fields: parsed.success ? "" : fieldsOf(parsed.error.issues) });
  const c = parsed.data;
  const holidays = `{${c.holidayDates.join(",")}}`;
  const rate = c.rate == null ? null : toMinor(c.rate).toString();
  const deposit = c.deposit == null ? null : toMinor(c.deposit).toString();
  let target: string | null = null;
  try {
    if (id?.success) {
      const rows = await exec(actor, sql`
        update app.academy_contracts set (title, starts_on, ends_on, billing_basis, rate_minor, deposit_minor, holiday_dates, terms_notes)
             = (${c.title}, ${c.startsOn}::date, ${c.endsOn}::date, ${c.billingBasis}, ${rate}::bigint, ${deposit}::bigint,
                ${holidays}::date[], ${c.termsNotes ?? null})
         where id = ${id.data}::uuid and organization_id = ${actor.organization.organizationId}::uuid returning id`);
      target = rows[0] ? id.data : null; // 0 rows: RLS refuses edits once the contract left draft
    } else {
      const [row] = await exec(actor, sql`
        insert into app.academy_contracts (organization_id, academy_id, reference, title, starts_on, ends_on, billing_basis,
                                           rate_minor, deposit_minor, holiday_dates, terms_notes, created_by)
        values (${actor.organization.organizationId}::uuid, ${c.academyId}::uuid, '', ${c.title}, ${c.startsOn}::date,
                ${c.endsOn}::date, ${c.billingBasis}, ${rate}::bigint, ${deposit}::bigint, ${holidays}::date[],
                ${c.termsNotes ?? null}, ${actor.userId}::uuid)
        returning id`);
      target = String(row!.id);
    }
  } catch (e) {
    back(locale, ret, { error: opsErrorKey(e) });
  }
  if (!target) back(locale, ret, { error: "notEditable" });
  back(locale, `${BASE}/contracts/${target}`, { ok: "saved" });
}

export async function addSlotAction(form: FormData) {
  const { locale, actor } = await guard(form);
  const contractId = uuid.parse(form.get("contractId"));
  const ret = `${BASE}/contracts/${contractId}`;
  const parsed = slotInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) back(locale, ret, { error: "validation", fields: fieldsOf(parsed.error.issues) });
  const s = parsed.data;
  try {
    await exec(actor, sql`
      insert into app.academy_contract_slots (organization_id, contract_id, resource_id, weekday, start_time, duration_minutes)
      values (${actor.organization.organizationId}::uuid, ${contractId}::uuid, ${s.resourceId}::uuid, ${s.weekday},
              ${s.startTime}::time, ${s.durationMinutes})`);
  } catch (e) {
    back(locale, ret, { error: opsErrorKey(e) === "forbidden" ? "notEditable" : opsErrorKey(e) });
  }
  back(locale, ret, { ok: "slotAdded" });
}

export async function removeSlotAction(form: FormData) {
  const { locale, actor } = await guard(form);
  const contractId = uuid.parse(form.get("contractId"));
  const slotId = uuid.parse(form.get("slotId"));
  const rows = await exec(actor, sql`update app.academy_contract_slots set removed_at = now()
                                       where id = ${slotId}::uuid and contract_id = ${contractId}::uuid returning id`);
  back(locale, `${BASE}/contracts/${contractId}`, rows[0] ? { ok: "slotRemoved" } : { error: "notEditable" });
}

export async function transitionContractAction(form: FormData) {
  const { locale, actor } = await guard(form);
  const id = uuid.parse(form.get("id"));
  const to = z.enum(CONTRACT_STATUSES).parse(form.get("to"));
  const reason = String(form.get("reason") ?? "").trim() || null;
  try {
    await exec(actor, sql`select app.transition_academy_contract(${id}::uuid, ${to}, ${reason})`, reason ?? undefined);
  } catch (e) {
    back(locale, `${BASE}/contracts/${id}`, { error: opsErrorKey(e) });
  }
  back(locale, `${BASE}/contracts/${id}`, { ok: `status_${to}` });
}

export async function renewContractAction(form: FormData) {
  const { locale, actor } = await guard(form);
  const id = uuid.parse(form.get("id"));
  const dates = z.object({ startsOn: z.iso.date(), endsOn: z.iso.date() }).safeParse(Object.fromEntries(form));
  if (!dates.success || dates.data.endsOn < dates.data.startsOn) back(locale, `${BASE}/contracts/${id}`, { error: "validation" });
  let next: string;
  try {
    const [row] = await exec(actor, sql`select app.renew_academy_contract(${id}::uuid, ${dates.data.startsOn}::date, ${dates.data.endsOn}::date) as id`);
    next = String(row!.id);
  } catch (e) {
    back(locale, `${BASE}/contracts/${id}`, { error: opsErrorKey(e) });
  }
  back(locale, `${BASE}/contracts/${next}`, { ok: "renewed" });
}

export async function allocateContractAction(form: FormData) {
  const { locale, actor } = await guard(form);
  const id = uuid.parse(form.get("id"));
  const parsed = allocationInput.safeParse(Object.fromEntries(form));
  const ret = `${BASE}/contracts/${id}?from=${form.get("from") ?? ""}&to=${form.get("to") ?? ""}`;
  if (!parsed.success) back(locale, ret, { error: "validation", fields: fieldsOf(parsed.error.issues) });
  const a = parsed.data;
  let created = 0;
  try {
    const rows = await exec(actor, sql`select * from app.allocate_academy_contract(${id}::uuid, ${a.from}::date, ${a.to}::date, ${a.skipConflicts})`);
    created = rows.reduce((n, r) => n + Number(r.created), 0);
  } catch (e) {
    back(locale, ret, { error: opsErrorKey(e) });
  }
  back(locale, `${BASE}/contracts/${id}`, { ok: created > 0 ? "allocated" : "nothingAllocated" });
}

// ---------------------------------------------------------------------- camps
export async function saveCampAction(form: FormData) {
  const { locale, actor } = await guard(form);
  const parsed = campInput.safeParse({ ...Object.fromEntries(form), weekdays: form.getAll("weekdays") });
  if (!parsed.success) back(locale, `${BASE}/camps?new=1`, { error: "validation", fields: fieldsOf(parsed.error.issues) });
  const m = parsed.data;
  try {
    await exec(actor, sql`
      insert into app.academy_camps (organization_id, academy_id, name, starts_on, ends_on, weekdays, start_time, duration_minutes,
                                     resource_id, capacity, age_min, age_max, notes, created_by)
      values (${actor.organization.organizationId}::uuid, ${m.academyId}::uuid, ${m.name}, ${m.startsOn}::date, ${m.endsOn}::date,
              ${pgIntArray(m.weekdays)}::smallint[], ${m.startTime}::time, ${m.durationMinutes}, ${m.resourceId}::uuid,
              ${m.capacity ?? null}::int, ${m.ageMin ?? null}::smallint, ${m.ageMax ?? null}::smallint, ${m.notes ?? null},
              ${actor.userId}::uuid)`);
  } catch (e) {
    back(locale, `${BASE}/camps?new=1`, { error: opsErrorKey(e) });
  }
  back(locale, `${BASE}/camps`, { ok: "campSaved" });
}

export async function scheduleCampAction(form: FormData) {
  const { locale, actor } = await guard(form);
  const id = uuid.parse(form.get("id"));
  const skip = form.get("skipConflicts") === "on";
  try {
    await exec(actor, sql`select * from app.schedule_academy_camp(${id}::uuid, ${skip})`);
  } catch (e) {
    back(locale, `${BASE}/camps`, { error: opsErrorKey(e) });
  }
  back(locale, `${BASE}/camps`, { ok: "campScheduled" });
}

export async function cancelCampAction(form: FormData) {
  const { locale, actor } = await guard(form);
  const id = uuid.parse(form.get("id"));
  const reason = String(form.get("reason") ?? "").trim();
  try {
    await exec(actor, sql`select app.cancel_academy_camp(${id}::uuid, ${reason})`, reason);
  } catch (e) {
    back(locale, `${BASE}/camps`, { error: opsErrorKey(e) });
  }
  back(locale, `${BASE}/camps`, { ok: "campCancelled" });
}

// ------------------------------------------------ coaches & representatives
export async function addPersonAction(form: FormData) {
  const { locale, actor } = await guard(form);
  const academyId = uuid.safeParse(form.get("academyId"));
  const parsed = contactInput.safeParse(Object.fromEntries(form));
  if (!academyId.success || !parsed.success || !(PEOPLE_ROLES as readonly string[]).includes(parsed.data.role)) {
    back(locale, `${BASE}/coaches?new=1`, { error: "validation", fields: parsed.success ? "academyId" : fieldsOf(parsed.error.issues) });
  }
  const c = parsed.data;
  try {
    await exec(actor, sql`
      insert into app.academy_contacts (organization_id, academy_id, full_name, role, email, phone, is_primary, notes)
      values (${actor.organization.organizationId}::uuid, ${academyId.data}::uuid, ${c.fullName}, ${c.role}, ${c.email ?? null},
              ${c.phone ?? null}, false, ${c.notes ?? null})`);
  } catch (e) {
    back(locale, `${BASE}/coaches?new=1`, { error: opsErrorKey(e) });
  }
  back(locale, `${BASE}/coaches`, { ok: "personSaved" });
}

export async function setPersonActiveAction(form: FormData) {
  const { locale, actor } = await guard(form);
  const id = uuid.parse(form.get("id"));
  const active = form.get("active") === "1";
  await exec(actor, sql`update app.academy_contacts
                           set archived_at = ${active ? sql`null` : sql`now()`}, is_primary = case when ${active} then is_primary else false end
                         where id = ${id}::uuid and organization_id = ${actor.organization.organizationId}::uuid`,
             active ? "contact reactivated" : "contact deactivated");
  back(locale, `${BASE}/coaches${active ? "" : "?state=active"}`, { ok: active ? "personActivated" : "personDeactivated" });
}

// ------------------------------------------------------------------ settings
export async function saveSettingsAction(form: FormData) {
  const { locale, actor } = await guard(form);
  const parsed = settingsInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) back(locale, `${BASE}/settings`, { error: "validation", fields: fieldsOf(parsed.error.issues) });
  const s = parsed.data;
  try {
    await exec(actor, sql`
      insert into app.academy_settings (organization_id, renewal_reminder_days, default_session_minutes, default_resource_id,
                                        managers_can_approve, show_advertised_schedules, updated_by)
      values (${actor.organization.organizationId}::uuid, ${s.renewalReminderDays}, ${s.defaultSessionMinutes},
              ${s.defaultResourceId ?? null}::uuid, ${s.managersCanApprove}, ${s.showAdvertisedSchedules}, ${actor.userId}::uuid)
      on conflict (organization_id) do update set
        renewal_reminder_days = excluded.renewal_reminder_days, default_session_minutes = excluded.default_session_minutes,
        default_resource_id = excluded.default_resource_id, managers_can_approve = excluded.managers_can_approve,
        show_advertised_schedules = excluded.show_advertised_schedules, updated_by = excluded.updated_by`);
  } catch (e) {
    back(locale, `${BASE}/settings`, { error: opsErrorKey(e) });
  }
  back(locale, `${BASE}/settings`, { ok: "settingsSaved" });
}

// ------------------------------------------- sessions (via the booking service)
export async function cancelSessionAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const actor = await authorize(locale, "bookings.cancel");
  const ret = String(form.get("back") ?? `${BASE}/schedules`);
  const id = uuid.parse(form.get("id"));
  const reason = String(form.get("reason") ?? "").trim();
  try {
    await transitionBooking(actor, id, "cancelled", reason);
  } catch (e) {
    back(locale, ret, { error: opsErrorKey(e) });
  }
  back(locale, ret, { ok: "sessionCancelled" });
}

export async function rescheduleSessionAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const actor = await authorize(locale, "bookings.modify");
  const ret = String(form.get("back") ?? `${BASE}/schedules`);
  const p = z
    .object({ id: z.uuid(), date: z.iso.date(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), minutes: z.coerce.number().int().min(30).max(600), reason: z.string().trim().min(3).max(500) })
    .safeParse(Object.fromEntries(form));
  if (!p.success) back(locale, ret, { error: "validation", fields: fieldsOf(p.error.issues) });
  const start = zonedTimeToInstant(p.data.date as BusinessDate, p.data.time);
  const end = new Date(start.getTime() + p.data.minutes * 60_000);
  try {
    await moveBooking(actor, p.data.id, start.toISOString(), end.toISOString(), p.data.reason);
  } catch (e) {
    back(locale, ret, { error: opsErrorKey(e) });
  }
  back(locale, ret, { ok: "sessionMoved" });
}
