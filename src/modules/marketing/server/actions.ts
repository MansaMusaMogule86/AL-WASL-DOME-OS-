"use server";

import { sql, type SQL } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asCurrentUser, authorize, type StaffActor } from "@/lib/auth/actor";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { localeField } from "@/modules/authentication/schemas";
import { errorKey } from "@/modules/bookings/errors";
import type { Permission } from "@/modules/permissions/catalogue";

/** Marketing & communications actions (D-059): one dispatcher, a Zod schema per op; RLS / SQL functions re-check everything. */
const optUuid = z.preprocess((v) => v ?? "", z.union([z.literal(""), z.uuid()])).transform((v) => (v === "" ? null : v));
const optText = (max: number) => z.preprocess((v) => v ?? "", z.string().trim().max(max)).transform((v) => (v === "" ? null : v));
const phone = z.preprocess((v) => String(v ?? "").replace(/[\s()-]/g, ""), z.union([z.literal(""), z.string().regex(/^\+[1-9][0-9]{6,14}$/)]))
  .transform((v) => (v === "" ? null : v));
const email = z.preprocess((v) => String(v ?? "").trim(), z.union([z.literal(""), z.email().max(254)])).transform((v) => (v === "" ? null : v));

type Ctx = { actor: StaffActor; orgId: string };
type Row = Record<string, unknown> | undefined;
type Op = { permission: Permission; schema: z.ZodType; run: (c: Ctx, d: unknown) => SQL; ok: string; to: (r: Row, d: unknown, back: string) => string };
const op = <S extends z.ZodType>(o: { permission: Permission; schema: S; run: (c: Ctx, d: z.output<S>) => SQL; ok: string; to: (r: Row, d: z.output<S>, back: string) => string }): Op =>
  o as unknown as Op;
const withParam = (back: string, k: string, v: string) => `${back}${back.includes("?") ? "&" : "?"}${k}=${v}`;

const OPS: Record<string, Op> = {
  "msg.log": op({
    permission: "communications.manage",
    schema: z.object({ channel: z.enum(["whatsapp", "email"]), direction: z.enum(["outbound", "inbound"]), customerId: optUuid, contactId: optUuid,
      contactName: optText(160), contactPhone: phone, contactEmail: email, subject: optText(200), body: z.string().trim().min(1).max(4000), templateId: optUuid })
      .refine((d) => (d.channel === "whatsapp" ? d.contactPhone != null : d.contactEmail != null)),
    run: (c, d) => sql`insert into app.communications (organization_id, customer_id, contact_id, academy_id, contact_name, contact_phone, contact_email,
      channel, direction, subject, body, template_id, created_by)
      values (${c.orgId}::uuid, ${d.customerId}::uuid, ${d.contactId}::uuid,
              (select academy_id from app.academy_contacts where id = ${d.contactId}::uuid and organization_id = ${c.orgId}::uuid),
              ${d.contactName}, ${d.contactPhone}, ${d.contactEmail}, ${d.channel}, ${d.direction}, ${d.subject}, ${d.body}, ${d.templateId}::uuid,
              ${c.actor.userId}::uuid) returning id, direction`,
    ok: "messageLogged", to: (r, _d, back) => (r?.direction === "outbound" ? withParam(back, "logged", String(r?.id)) : back),
  }),
};

const SAFE = /^app\/marketing\/(whatsapp|inbox|campaigns|promotions|coupons|automations|retention)(\/[0-9a-f-]{36})?(\?[a-zA-Z0-9=&_%.+@-]*)?$/;

function back(locale: string, target: string, status: Record<string, string>): never {
  const safe = SAFE.test(target) ? target : "app/marketing/whatsapp";
  const [path, query = ""] = safe.split("?");
  const qs = new URLSearchParams(query);
  for (const k of ["ok", "error"]) qs.delete(k);
  for (const [k, v] of Object.entries(status)) qs.set(k, v);
  revalidatePath(`/${locale}/app`, "layout");
  redirect(`/${locale}/${path}?${qs}`);
}

export async function marketingAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const def = OPS[String(form.get("op"))];
  const actor = await authorize(locale, def?.permission ?? "marketing.manage");
  const ret = String(form.get("back") ?? "app/marketing/whatsapp");
  if (!def) back(locale, ret, { error: "validation" });
  if (!(await checkRateLimit("mutation", actor.userId))) back(locale, ret, { error: "rateLimited" });
  const input: Record<string, unknown> = Object.fromEntries([...form.entries()].filter(([k]) => !["locale", "op", "back"].includes(k) && !k.startsWith("$")));
  const parsed = def!.schema.safeParse(input);
  if (!parsed.success) back(locale, ret, { error: "validation" });
  let target = ret;
  let status: Record<string, string> = { ok: def!.ok };
  try {
    const rows = (await asCurrentUser(actor.claims, (tx) => tx.execute(def!.run({ actor, orgId: actor.organization.organizationId }, parsed.data)))) as unknown as Record<string, unknown>[];
    if (!rows[0]) throw Object.assign(new Error("not found"), { code: "AW023" });
    target = def!.to(rows[0], parsed.data, ret);
  } catch (e) {
    status = { error: errorKey(e) };
  }
  back(locale, target, status);
}
