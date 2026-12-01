"use server";

import { sql, type SQL } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asCurrentUser, authorize, type StaffActor } from "@/lib/auth/actor";
import { parseBusinessDate } from "@/lib/dates";
import { parseMajor } from "@/lib/money";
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

const uuid = z.uuid();
const date = z.string().refine((v) => { try { parseBusinessDate(v); return true; } catch { return false; } });
const optDate = z.preprocess((v) => v ?? "", z.union([z.literal(""), date])).transform((v) => (v === "" ? null : v));
const money = (allowEmpty: boolean) => z.preprocess((v) => v ?? "", z.string().trim()).transform((v, ctx) => {
  if (v === "") { if (allowEmpty) return null; ctx.addIssue({ code: "custom", message: "money" }); return z.NEVER; }
  try { const m = parseMajor(v, "AED").amountMinor; if (m <= 0n) throw new Error("non-positive"); return m.toString(); }
  catch { ctx.addIssue({ code: "custom", message: "money" }); return z.NEVER; }
});
/** "20" / "12.5" percent → basis points, without floating point. */
const percentBps = z.preprocess((v) => String(v ?? "").trim().replace(",", "."), z.union([z.literal(""), z.string().regex(/^\d{1,3}(\.\d{1,2})?$/)]))
  .transform((v, ctx) => {
    if (v === "") return null;
    const [w, f = ""] = v.split(".");
    const bps = Number(w) * 100 + Number((f + "00").slice(0, 2));
    if (bps < 1 || bps > 10000) { ctx.addIssue({ code: "custom", message: "rate" }); return z.NEVER; }
    return bps;
  });
const optInt = (min: number, max: number) => z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().int().min(min).max(max).nullable());
const bookingRef = z.preprocess((v) => String(v ?? "").trim().toUpperCase(), z.string().regex(/^BK-[0-9]{6}-[A-Z0-9]{5}$/));

type Ctx = { actor: StaffActor; orgId: string };
type Row = Record<string, unknown> | undefined;
type Op = { permission: Permission; schema: z.ZodType; run: (c: Ctx, d: unknown) => SQL; ok: string; to: (r: Row, d: unknown, back: string) => string };
const op = <S extends z.ZodType>(o: { permission: Permission; schema: S; run: (c: Ctx, d: z.output<S>) => SQL; ok: string; to: (r: Row, d: z.output<S>, back: string) => string }): Op =>
  o as unknown as Op;
const withParam = (back: string, k: string, v: string) => `${back}${back.includes("?") ? "&" : "?"}${k}=${v}`;

const COUPONS = "app/marketing/coupons";
const PROMOS = "app/marketing/promotions";
const CAMPAIGNS = "app/marketing/campaigns";
const AUTOMATIONS = "app/marketing/automations";
const autoKey = z.string().regex(/^[a-z_]+:[0-9a-f-]{36}(:[0-9-]{4,10})?$/);
const kind = z.enum(["booking_reminder", "thank_you", "membership_expiring", "win_back", "birthday"]);
const time = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);
const list = (v: unknown) => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]);

const OPS: Record<string, Op> = {
  "coupon.create": op({
    permission: "marketing.manage",
    schema: z.object({ code: z.preprocess((v) => String(v ?? "").trim().toUpperCase(), z.string().regex(/^[A-Z0-9][A-Z0-9-]{2,23}$/)),
      name: z.string().trim().min(2).max(120), kind: z.enum(["percent", "fixed"]), percent: percentBps, amount: money(true), cap: money(true),
      minBooking: money(true), validFrom: optDate, validTo: optDate, maxUses: optInt(1, 1000000), maxPerCustomer: optInt(1, 1000), notes: optText(1000) })
      .refine((d) => (d.kind === "percent" ? d.percent != null : d.amount != null)),
    run: (c, d) => sql`insert into app.coupons (organization_id, code, name, kind, percent_bps, amount_minor, cap_minor, min_booking_minor, valid_from,
      valid_to, max_uses, max_uses_per_customer, notes, created_by)
      values (${c.orgId}::uuid, ${d.code}, ${d.name}, ${d.kind}, ${d.kind === "percent" ? d.percent : null}::int, ${d.kind === "fixed" ? d.amount : null}::bigint,
              ${d.cap}::bigint, ${d.minBooking}::bigint, ${d.validFrom}::date, ${d.validTo}::date, ${d.maxUses}::int, ${d.maxPerCustomer}::int, ${d.notes},
              ${c.actor.userId}::uuid) returning id`,
    ok: "couponCreated", to: () => COUPONS,
  }),
  "coupon.active": op({
    permission: "marketing.manage", schema: z.object({ couponId: uuid, active: z.enum(["0", "1"]) }),
    run: (c, d) => sql`update app.coupons set active = ${d.active === "1"} where id = ${d.couponId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: () => COUPONS,
  }),
  "coupon.redeem": op({
    permission: "vouchers.redeem",
    schema: z.object({ code: z.preprocess((v) => String(v ?? "").trim().toUpperCase(), z.string().regex(/^[A-Z0-9][A-Z0-9-]{2,23}$/)), reference: bookingRef }),
    run: (c, d) => sql`select app.redeem_coupon(${c.orgId}::uuid, ${d.code}, ${d.reference}) as id`,
    ok: "couponRedeemed", to: () => COUPONS,
  }),
  "coupon.void": op({
    permission: "marketing.manage", schema: z.object({ redemptionId: uuid, reason: z.string().trim().min(3).max(500) }),
    run: (_c, d) => sql`select app.void_coupon_redemption(${d.redemptionId}::uuid, ${d.reason}) as id`,
    ok: "couponVoided", to: () => COUPONS,
  }),
  "promo.create": op({
    permission: "pricing.manage",
    schema: z.object({ name: z.string().trim().min(2).max(120), kind: z.enum(["percent", "price"]), percent: percentBps, price: money(true),
      weekdays: z.preprocess(list, z.array(z.coerce.number().int().min(1).max(7)).min(1).max(7)), start: time, end: time,
      validFrom: date, validTo: date, resources: z.preprocess(list, z.array(uuid).min(1).max(50)), notes: optText(1000) })
      .refine((d) => (d.kind === "percent" ? d.percent != null && d.percent <= 9000 : d.price != null))
      .refine((d) => d.validTo >= d.validFrom && (d.end === "00:00" || d.end > d.start)),
    run: (c, d) => sql`select app.create_promotion(${c.orgId}::uuid, ${d.name}, ${d.kind}, ${d.kind === "percent" ? d.percent : null}::int,
      ${d.kind === "price" ? d.price : null}::bigint, ${`{${[...new Set(d.weekdays)].sort().join(",")}}`}::smallint[], ${d.start}::time, ${d.end}::time,
      ${d.validFrom}::date, ${d.validTo}::date, ${`{${d.resources.join(",")}}`}::uuid[], ${d.notes}) as id`,
    ok: "promotionCreated", to: () => PROMOS,
  }),
  "promo.end": op({
    permission: "pricing.manage", schema: z.object({ promotionId: uuid, reason: z.string().trim().min(3).max(500) }),
    run: (_c, d) => sql`select app.end_promotion(${d.promotionId}::uuid, ${d.reason}) as id`,
    ok: "promotionEnded", to: () => PROMOS,
  }),
  "campaign.create": op({
    permission: "marketing.manage",
    schema: z.object({ name: z.string().trim().min(2).max(120), channel: z.enum(["whatsapp", "email"]),
      segment: z.enum(["all", "members", "new", "regulars", "at_risk", "lapsed", "birthdays"]), subject: optText(200), body: z.string().trim().min(2).max(2000),
      couponId: optUuid }).refine((d) => d.channel === "whatsapp" || d.subject != null),
    run: (c, d) => sql`insert into app.campaigns (organization_id, name, channel, segment, subject, body, coupon_id, created_by)
      values (${c.orgId}::uuid, ${d.name}, ${d.channel}, ${d.segment}, ${d.channel === "email" ? d.subject : null}, ${d.body}, ${d.couponId}::uuid,
              ${c.actor.userId}::uuid) returning id`,
    ok: "campaignCreated", to: (r) => `${CAMPAIGNS}/${String(r?.id)}`,   // also used by the retention page's win-back button
  }),
  "campaign.send": op({
    permission: "marketing.manage", schema: z.object({ campaignId: uuid, customerId: uuid }),
    run: (_c, d) => sql`select app.log_campaign_message(${d.campaignId}::uuid, ${d.customerId}::uuid) as id`,
    ok: "messageLogged", to: (r, d) => `${CAMPAIGNS}/${d.campaignId}?logged=${String(r?.id)}`,
  }),
  "campaign.close": op({
    permission: "marketing.manage", schema: z.object({ campaignId: uuid, status: z.enum(["completed", "cancelled"]) }),
    run: (_c, d) => sql`select app.close_campaign(${d.campaignId}::uuid, ${d.status}) as id`,
    ok: "campaignClosed", to: (_r, d) => `${CAMPAIGNS}/${d.campaignId}`,
  }),
  "auto.save": op({
    permission: "marketing.manage",
    schema: z.object({ kind, enabled: z.enum(["0", "1"]), body: z.string().trim().min(2).max(1000), couponId: optUuid }),
    run: (c, d) => sql`insert into app.automation_rules (organization_id, kind, enabled, body, coupon_id, updated_by)
      values (${c.orgId}::uuid, ${d.kind}, ${d.enabled === "1"}, ${d.body}, ${d.couponId}::uuid, ${c.actor.userId}::uuid)
      on conflict (organization_id, kind) do update set enabled = excluded.enabled, body = excluded.body, coupon_id = excluded.coupon_id,
        updated_by = excluded.updated_by returning kind`,
    ok: "saved", to: () => AUTOMATIONS,
  }),
  "auto.send": op({
    permission: "marketing.read", schema: z.object({ key: autoKey }),
    run: (c, d) => sql`select app.log_automation_message(${c.orgId}::uuid, ${d.key}) as id`,
    ok: "messageLogged", to: (r) => `${AUTOMATIONS}?logged=${String(r?.id)}`,
  }),
  "auto.skip": op({
    permission: "marketing.read", schema: z.object({ key: autoKey }),
    run: (c, d) => sql`select app.skip_automation_message(${c.orgId}::uuid, ${d.key}) as id`,
    ok: "automationSkipped", to: () => AUTOMATIONS,
  }),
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
  const input: Record<string, unknown> = {};
  for (const [k, v] of form.entries()) {
    if (["locale", "op", "back"].includes(k) || k.startsWith("$")) continue;
    input[k] = k in input ? [...list(input[k]), v] : v;   // repeated fields (checkbox groups) become arrays
  }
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
