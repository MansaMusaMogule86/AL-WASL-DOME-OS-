"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asCurrentUser, authorize } from "@/lib/auth/actor";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { localeField } from "@/modules/authentication/schemas";
import { academyInput, contactInput, sourceInput } from "../schemas";
import { AcademyNotFound, saveAcademy } from "./service";

export interface AcademyActionState {
  ok?: boolean;
  error?: "validation" | "forbidden" | "duplicate" | "notFound" | "rateLimited" | "generic";
  fieldErrors?: Record<string, string>;
}

const uuid = z.uuid();

function fieldErrors(issues: { path: PropertyKey[]; message: string }[]) {
  const out: Record<string, string> = {};
  for (const i of issues) out[String(i.path[0] ?? "form")] ??= /^[a-zA-Z]+$/.test(i.message) && i.message.length < 30 ? i.message : "invalid";
  return out;
}

function mapDbError(e: unknown): AcademyActionState {
  const err = e as { code?: string; cause?: { code?: string } };
  const code = err.cause?.code ?? err.code;
  if (code === "42501") return { error: "forbidden" };
  if (code === "23505") return { error: "duplicate" };
  if (code === "23514" || code === "22P02") return { error: "validation" };
  console.error("[academies] unexpected database error", code);
  return { error: "generic" };
}

/** FormData → object; multi-value fields (weekdays) stay arrays. */
function formObject(form: FormData) {
  const o: Record<string, unknown> = Object.fromEntries(form);
  o.advertisedWeekdays = form.getAll("advertisedWeekdays");
  return o;
}

async function guard(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const actor = await authorize(locale, "academies.manage");
  return { locale, actor, limited: !(await checkRateLimit("mutation", actor.userId)) };
}

export async function saveAcademyAction(_prev: AcademyActionState, form: FormData): Promise<AcademyActionState> {
  const { locale, actor, limited } = await guard(form);
  if (limited) return { error: "rateLimited" };
  const parsed = academyInput.safeParse(formObject(form));
  if (!parsed.success) return { error: "validation", fieldErrors: fieldErrors(parsed.error.issues) };
  const a = parsed.data;
  const id = form.get("id") ? uuid.safeParse(form.get("id")) : null;
  if (id && !id.success) return { error: "notFound" };
  let savedId: string;
  try {
    savedId = await saveAcademy(actor, a, id?.success ? id.data : undefined);
  } catch (e) {
    if (e instanceof AcademyNotFound) return { error: "notFound" };
    return mapDbError(e);
  }
  revalidatePath(`/${locale}/app/academies`, "layout");
  redirect(`/${locale}/app/academies/${savedId}`);
}

export async function setAcademyArchivedAction(form: FormData): Promise<void> {
  const { locale, actor, limited } = await guard(form);
  const id = uuid.parse(form.get("id"));
  if (!limited) {
    const archive = form.get("archive") === "1";
    await asCurrentUser(actor.claims, (tx) =>
      tx.execute(sql`update app.academies set archived_at = ${archive ? sql`now()` : sql`null`}
                      where id = ${id}::uuid and organization_id = ${actor.organization.organizationId}::uuid`),
      archive ? "academy archived" : "academy restored",
    );
  }
  revalidatePath(`/${locale}/app/academies`, "layout");
  redirect(`/${locale}/app/academies/${id}`);
}

export async function addContactAction(_prev: AcademyActionState, form: FormData): Promise<AcademyActionState> {
  const { locale, actor, limited } = await guard(form);
  if (limited) return { error: "rateLimited" };
  const academyId = uuid.safeParse(form.get("academyId"));
  if (!academyId.success) return { error: "notFound" };
  const parsed = contactInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "validation", fieldErrors: fieldErrors(parsed.error.issues) };
  const c = parsed.data;
  const org = actor.organization.organizationId;
  try {
    await asCurrentUser(actor.claims, async (tx) => {
      if (c.isPrimary) {
        await tx.execute(sql`update app.academy_contacts set is_primary = false
                              where academy_id = ${academyId.data}::uuid and is_primary and archived_at is null`);
      }
      await tx.execute(sql`
        insert into app.academy_contacts (organization_id, academy_id, full_name, role, email, phone, is_primary, notes)
        values (${org}::uuid, ${academyId.data}::uuid, ${c.fullName}, ${c.role}, ${c.email ?? null}, ${c.phone ?? null},
                ${c.isPrimary}, ${c.notes ?? null})`);
    });
  } catch (e) {
    return mapDbError(e);
  }
  revalidatePath(`/${locale}/app/academies`, "layout");
  return { ok: true };
}

export async function archiveContactAction(form: FormData): Promise<void> {
  const { locale, actor, limited } = await guard(form);
  const id = uuid.parse(form.get("id"));
  const academyId = uuid.parse(form.get("academyId"));
  if (!limited) {
    await asCurrentUser(actor.claims, (tx) =>
      tx.execute(sql`update app.academy_contacts set archived_at = now(), is_primary = false
                      where id = ${id}::uuid and organization_id = ${actor.organization.organizationId}::uuid`),
    );
  }
  revalidatePath(`/${locale}/app/academies`, "layout");
  redirect(`/${locale}/app/academies/${academyId}?tab=contacts`);
}

export async function addSourceAction(_prev: AcademyActionState, form: FormData): Promise<AcademyActionState> {
  const { locale, actor, limited } = await guard(form);
  if (limited) return { error: "rateLimited" };
  const academyId = uuid.safeParse(form.get("academyId"));
  if (!academyId.success) return { error: "notFound" };
  const parsed = sourceInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "validation", fieldErrors: fieldErrors(parsed.error.issues) };
  const s = parsed.data;
  try {
    await asCurrentUser(actor.claims, (tx) =>
      tx.execute(sql`
        insert into app.academy_verification_sources (organization_id, academy_id, source_type, url, checked_on, outcome,
                                                      summary, created_by)
        values (${actor.organization.organizationId}::uuid, ${academyId.data}::uuid, ${s.sourceType}, ${s.url ?? null},
                ${s.checkedOn ?? null}::date, ${s.outcome}, ${s.summary}, ${actor.userId}::uuid)`),
    );
  } catch (e) {
    return mapDbError(e);
  }
  revalidatePath(`/${locale}/app/academies`, "layout");
  return { ok: true };
}
