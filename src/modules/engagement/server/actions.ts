"use server";

import { sql, type SQL } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asCurrentUser, authorize, type StaffActor } from "@/lib/auth/actor";
import { parseMajor } from "@/lib/money";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { localeField } from "@/modules/authentication/schemas";
import { errorKey } from "@/modules/bookings/errors";
import type { Permission } from "@/modules/permissions/catalogue";

/** Communications desk, loyalty and customer credits actions (D-056). Every rule is re-checked in SQL. */
const uuid = z.uuid();
const optUuid = z.preprocess((v) => v ?? "", z.union([z.literal(""), z.uuid()])).transform((v) => (v === "" ? null : v));
const optText = (max: number) => z.preprocess((v) => v ?? "", z.string().trim().max(max)).transform((v) => (v === "" ? null : v));
const reason = z.string().trim().min(3).max(500);
const checkbox = z.preprocess((v) => v === "on" || v === "1", z.boolean());
const phone = z.preprocess((v) => v ?? "", z.string().trim()).transform((v) => v.replace(/[\s-]/g, ""))
  .pipe(z.union([z.literal(""), z.string().regex(/^\+[1-9][0-9]{6,14}$/)])).transform((v) => (v === "" ? null : v));
const email = z.preprocess((v) => v ?? "", z.string().trim().toLowerCase()).pipe(z.union([z.literal(""), z.email().max(254)])).transform((v) => (v === "" ? null : v));
const amount = z.preprocess((v) => v ?? "", z.string().trim()).transform((v, ctx) => {
  try { const m = parseMajor(v, "AED").amountMinor; if (m <= 0n) throw new Error("x"); return m.toString(); }
  catch { ctx.addIssue({ code: "custom", message: "money" }); return z.NEVER; }
});
const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

type Ctx = { actor: StaffActor; orgId: string };
type Row = Record<string, unknown> | undefined;
type Op = { permission: Permission; schema: z.ZodType; run: (c: Ctx, d: unknown) => SQL; ok: string; to: (r: Row, d: unknown, back: string) => string };
const op = <S extends z.ZodType>(o: { permission: Permission; schema: S; run: (c: Ctx, d: z.output<S>) => SQL; ok: string; to: (r: Row, d: z.output<S>, back: string) => string }): Op =>
  o as unknown as Op;
const COMMS = "app/academies/communications";
const loy = (c: string) => `app/loyalty?customer=${c}`;
const cred = (c: string) => `app/credits?customer=${c}`;

const OPS: Record<string, Op> = {
  "template.create": op({
    permission: "communications.manage",
    schema: z.object({ name: z.string().trim().min(2).max(80), channel: z.enum(["any", "whatsapp", "email"]), subject: optText(200),
      bodyEn: z.string().trim().min(2).max(4000), bodyAr: optText(4000) }),
    run: (c, d) => sql`insert into app.message_templates (organization_id, name, channel, subject, body_en, body_ar, created_by)
      values (${c.orgId}::uuid, ${d.name}, ${d.channel}, ${d.subject}, ${d.bodyEn}, ${d.bodyAr}, ${c.actor.userId}::uuid) returning id`,
    ok: "templateCreated", to: () => `${COMMS}?tab=templates`,
  }),
  "template.active": op({
    permission: "communications.manage", schema: z.object({ templateId: uuid, active: z.enum(["0", "1"]) }),
    run: (c, d) => sql`update app.message_templates set active = ${d.active === "1"} where id = ${d.templateId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: () => `${COMMS}?tab=templates`,
  }),
  "comm.log": op({
    permission: "communications.manage",
    schema: z.object({ academyId: optUuid, contactId: optUuid, contactName: optText(160), contactPhone: phone, contactEmail: email,
      channel: z.enum(["whatsapp", "email", "phone_call", "sms", "in_person", "other"]), direction: z.enum(["outbound", "inbound"]),
      subject: optText(200), body: z.string().trim().min(1).max(4000), templateId: optUuid }),
    run: (c, d) => sql`insert into app.communications (organization_id, academy_id, contact_id, contact_name, contact_phone, contact_email,
      channel, direction, subject, body, template_id, created_by)
      values (${c.orgId}::uuid, ${d.academyId}::uuid, ${d.contactId}::uuid, ${d.contactName}, ${d.contactPhone}, ${d.contactEmail},
              ${d.channel}, ${d.direction}, ${d.subject}, ${d.body}, ${d.templateId}::uuid, ${c.actor.userId}::uuid) returning id`,
    ok: "messageLogged", to: (r) => `${COMMS}?logged=${String(r?.id)}`,
  }),
  "loyalty.settings": op({
    permission: "loyalty.manage",
    schema: z.object({ enabled: checkbox, pointsPerVisit: int(0, 1000), silverAt: int(1, 1000000), goldAt: int(2, 1000000) })
      .refine((d) => d.goldAt > d.silverAt),
    run: (c, d) => sql`insert into app.loyalty_settings (organization_id, enabled, points_per_visit, silver_at, gold_at)
      values (${c.orgId}::uuid, ${d.enabled}, ${d.pointsPerVisit}, ${d.silverAt}, ${d.goldAt})
      on conflict (organization_id) do update set enabled = excluded.enabled, points_per_visit = excluded.points_per_visit,
        silver_at = excluded.silver_at, gold_at = excluded.gold_at returning organization_id as id`,
    ok: "saved", to: () => "app/loyalty",
  }),
  "loyalty.visit": op({
    permission: "loyalty.manage", schema: z.object({ customerId: uuid }),
    run: (c, d) => sql`select app.loyalty_award(${d.customerId}::uuid,
      coalesce((select points_per_visit from app.loyalty_settings where organization_id = ${c.orgId}::uuid), 10), 'Visit') as id`,
    ok: "pointsAwarded", to: (_r, d) => loy(d.customerId),
  }),
  "loyalty.award": op({
    permission: "loyalty.manage", schema: z.object({ customerId: uuid, points: int(1, 100000), reason: z.string().trim().min(2).max(300) }),
    run: (_c, d) => sql`select app.loyalty_award(${d.customerId}::uuid, ${d.points}, ${d.reason}) as id`,
    ok: "pointsAwarded", to: (_r, d) => loy(d.customerId),
  }),
  "loyalty.redeem": op({
    permission: "loyalty.manage", schema: z.object({ customerId: uuid, rewardId: uuid }),
    run: (_c, d) => sql`select app.loyalty_redeem(${d.customerId}::uuid, ${d.rewardId}::uuid) as id`,
    ok: "rewardRedeemed", to: (_r, d) => loy(d.customerId),
  }),
  "loyalty.adjust": op({
    permission: "loyalty.manage", schema: z.object({ customerId: uuid, points: int(-100000, 100000).refine((v) => v !== 0), reason }),
    run: (_c, d) => sql`select app.loyalty_adjust(${d.customerId}::uuid, ${d.points}, ${d.reason}) as id`,
    ok: "saved", to: (_r, d) => loy(d.customerId),
  }),
  "reward.create": op({
    permission: "loyalty.manage",
    schema: z.object({ nameEn: z.string().trim().min(2).max(80), nameAr: optText(80), pointsCost: int(1, 1000000), description: optText(500) }),
    run: (c, d) => sql`insert into app.loyalty_rewards (organization_id, name_en, name_ar, points_cost, description)
      values (${c.orgId}::uuid, ${d.nameEn}, ${d.nameAr}, ${d.pointsCost}, ${d.description}) returning id`,
    ok: "rewardCreated", to: () => "app/loyalty",
  }),
  "reward.active": op({
    permission: "loyalty.manage", schema: z.object({ rewardId: uuid, active: z.enum(["0", "1"]) }),
    run: (c, d) => sql`update app.loyalty_rewards set active = ${d.active === "1"} where id = ${d.rewardId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: () => "app/loyalty",
  }),
  "credit.topup": op({
    permission: "credits.use",
    schema: z.object({ customerId: uuid, amount, method: z.enum(["bank_transfer", "cash", "card_terminal", "cheque", "other"]), reference: optText(120) }),
    run: (_c, d) => sql`select app.add_customer_credit(${d.customerId}::uuid, 'topup', ${d.amount}::bigint, ${d.method}, ${d.reference}, null) as id`,
    ok: "creditAdded", to: (_r, d) => cred(d.customerId),
  }),
  "credit.issue": op({
    permission: "credits.issue",
    schema: z.object({ customerId: uuid, kind: z.enum(["goodwill", "refund_credit"]), amount, reason, reference: optText(120) }),
    run: (_c, d) => sql`select app.add_customer_credit(${d.customerId}::uuid, ${d.kind}, ${d.amount}::bigint, null, ${d.reference}, ${d.reason}) as id`,
    ok: "creditAdded", to: (_r, d) => cred(d.customerId),
  }),
  "credit.use": op({
    permission: "credits.use", schema: z.object({ customerId: uuid, amount, reference: z.string().trim().min(2).max(120) }),
    run: (_c, d) => sql`select app.use_customer_credit(${d.customerId}::uuid, ${d.amount}::bigint, ${d.reference}) as id`,
    ok: "creditUsed", to: (_r, d) => cred(d.customerId),
  }),
  "credit.reverse": op({
    permission: "credits.issue", schema: z.object({ customerId: uuid, entryId: uuid, reason }),
    run: (_c, d) => sql`select app.reverse_credit_entry(${d.entryId}::uuid, ${d.reason}) as id`,
    ok: "creditReversed", to: (_r, d) => cred(d.customerId),
  }),
};

const SAFE = /^app\/(academies\/communications|loyalty|credits)(\?[a-z=&_0-9-]*)?$/;

function back(locale: string, target: string, status: Record<string, string>): never {
  const t = SAFE.test(target) ? target : "app/loyalty";
  const [path, query = ""] = t.split("?");
  const qs = new URLSearchParams(query);
  for (const [k, v] of Object.entries(status)) qs.set(k, v);
  revalidatePath(`/${locale}/app`, "layout");
  redirect(`/${locale}/${path}?${qs}`);
}

export async function engagementAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const def = OPS[String(form.get("op"))];
  const actor = await authorize(locale, def?.permission ?? "loyalty.manage");
  const ret = String(form.get("back") ?? "app/loyalty");
  if (!def) back(locale, ret, { error: "validation" });
  if (!(await checkRateLimit("mutation", actor.userId))) back(locale, ret, { error: "rateLimited" });
  const input: Record<string, unknown> = Object.fromEntries([...form.entries()].filter(([k]) => !["locale", "op", "back"].includes(k) && !k.startsWith("$")));
  const parsed = def!.schema.safeParse(input);
  if (!parsed.success) back(locale, ret, { error: "validation" });
  let target = ret;
  let status: Record<string, string> = { ok: def!.ok };
  try {
    const rows = (await asCurrentUser(actor.claims, (tx) => tx.execute(def!.run({ actor, orgId: actor.organization.organizationId }, parsed.data)))) as unknown as Record<string, unknown>[];
    if (Array.isArray(rows) && rows.length === 0) status = { error: "notFound" };
    else target = def!.to(rows[0], parsed.data, ret);
  } catch (e) {
    status = { error: errorKey(e) };
  }
  back(locale, target, status);
}
