"use server";

import { sql, type SQL } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asCurrentUser, authorize, type StaffActor } from "@/lib/auth/actor";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { AFFILIATE_CATEGORIES, AFFILIATE_STATUSES, PAYOUT_METHODS } from "@/modules/affiliates/constants";
import { localeField } from "@/modules/authentication/schemas";
import { errorKey } from "@/modules/bookings/errors";
import type { Permission } from "@/modules/permissions/catalogue";

/** Affiliates & commissions actions (D-058): one dispatcher, a Zod schema per op; RLS / SQL functions re-check everything. */
const uuid = z.uuid();
const optText = (max: number) => z.preprocess((v) => v ?? "", z.string().trim().max(max)).transform((v) => (v === "" ? null : v));
const phone = z.preprocess((v) => String(v ?? "").replace(/[\s()-]/g, ""), z.union([z.literal(""), z.string().regex(/^\+[1-9][0-9]{6,14}$/)]))
  .transform((v) => (v === "" ? null : v));
const email = z.preprocess((v) => String(v ?? "").trim(), z.union([z.literal(""), z.email().max(254)])).transform((v) => (v === "" ? null : v));
const affiliateFields = {
  displayName: z.string().trim().min(2).max(120), category: z.enum(AFFILIATE_CATEGORIES), contactName: optText(120), phone, email,
  payoutMethod: z.enum(PAYOUT_METHODS), notes: optText(2000),
};

type Ctx = { actor: StaffActor; orgId: string };
type Row = Record<string, unknown> | undefined;
type Op = { permission: Permission; schema: z.ZodType; run: (c: Ctx, d: unknown) => SQL; ok: string; to: (r: Row, d: unknown, back: string) => string };
const op = <S extends z.ZodType>(o: { permission: Permission; schema: S; run: (c: Ctx, d: z.output<S>) => SQL; ok: string; to: (r: Row, d: z.output<S>, back: string) => string }): Op =>
  o as unknown as Op;
const DIR = "app/affiliates/directory";

const OPS: Record<string, Op> = {
  "affiliate.create": op({
    permission: "affiliates.manage", schema: z.object(affiliateFields),
    run: (c, d) => sql`insert into app.affiliates (organization_id, display_name, category, contact_name, phone, email, payout_method, notes, created_by)
      values (${c.orgId}::uuid, ${d.displayName}, ${d.category}, ${d.contactName}, ${d.phone}, ${d.email}, ${d.payoutMethod}, ${d.notes}, ${c.actor.userId}::uuid)
      returning id`,
    ok: "affiliateCreated", to: (r) => `${DIR}/${String(r?.id)}`,
  }),
  "affiliate.update": op({
    permission: "affiliates.manage", schema: z.object({ affiliateId: uuid, ...affiliateFields }),
    run: (c, d) => sql`update app.affiliates set display_name = ${d.displayName}, category = ${d.category}, contact_name = ${d.contactName},
      phone = ${d.phone}, email = ${d.email}, payout_method = ${d.payoutMethod}, notes = ${d.notes}
      where id = ${d.affiliateId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: (_r, d) => `${DIR}/${d.affiliateId}`,
  }),
  "affiliate.status": op({
    permission: "affiliates.manage", schema: z.object({ affiliateId: uuid, status: z.enum(AFFILIATE_STATUSES) }),
    run: (c, d) => sql`update app.affiliates set status = ${d.status} where id = ${d.affiliateId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: (_r, d) => `${DIR}/${d.affiliateId}`,
  }),
};

const SAFE = /^app\/affiliates(\/(directory|rules|referrals|ledger|payouts|performance|partners|vouchers))?(\/[0-9a-f-]{36})?(\?[a-z=&_0-9-]*)?$/;

function back(locale: string, target: string, status: Record<string, string>): never {
  const safe = SAFE.test(target) ? target : DIR;
  const [path, query = ""] = safe.split("?");
  const qs = new URLSearchParams(query);
  for (const [k, v] of Object.entries(status)) qs.set(k, v);
  revalidatePath(`/${locale}/app`, "layout");
  redirect(`/${locale}/${path}?${qs}`);
}

export async function affiliateAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const def = OPS[String(form.get("op"))];
  const actor = await authorize(locale, def?.permission ?? "affiliates.manage");
  const ret = String(form.get("back") ?? DIR);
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
