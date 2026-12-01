"use server";

import { sql, type SQL } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asCurrentUser, authorize, type StaffActor } from "@/lib/auth/actor";
import { parseBusinessDate } from "@/lib/dates";
import { parseMajor } from "@/lib/money";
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

const date = z.string().refine((v) => { try { parseBusinessDate(v); return true; } catch { return false; } });
const money = (allowEmpty: boolean) => z.preprocess((v) => v ?? "", z.string().trim()).transform((v, ctx) => {
  if (v === "") { if (allowEmpty) return null; ctx.addIssue({ code: "custom", message: "money" }); return z.NEVER; }
  try {
    const m = parseMajor(v, "AED").amountMinor;
    if (m <= 0n) throw new Error("non-positive");
    return m.toString();
  } catch { ctx.addIssue({ code: "custom", message: "money" }); return z.NEVER; }
});
/** "5" / "2.5" / "12.75" percent → basis points, without floating point. */
const percentBps = z.preprocess((v) => String(v ?? "").trim().replace(",", "."), z.union([z.literal(""), z.string().regex(/^\d{1,3}(\.\d{1,2})?$/)]))
  .transform((v, ctx) => {
    if (v === "") return null;
    const [w, f = ""] = v.split(".");
    const bps = Number(w) * 100 + Number((f + "00").slice(0, 2));
    if (bps < 1 || bps > 10000) { ctx.addIssue({ code: "custom", message: "rate" }); return z.NEVER; }
    return bps;
  });
const ruleTerms = {
  kind: z.enum(["percentage", "fixed"]), rate: percentBps, amount: money(true), appliesTo: z.enum(["every_booking", "first_booking"]),
  cap: money(true), minBase: money(true), effectiveFrom: date, note: optText(500),
};
const termsOk = (d: { kind: string; rate: number | null; amount: string | null }) => (d.kind === "percentage" ? d.rate != null : d.amount != null);
const saveRule = (c: Ctx, rule: string | null, d: { name?: string; scope?: string; affiliateId?: string | null; category?: string | null; kind: string;
  rate: number | null; amount: string | null; appliesTo: string; cap: string | null; minBase: string | null; effectiveFrom: string; note: string | null }) =>
  sql`select app.save_commission_rule(${c.orgId}::uuid, ${rule}::uuid, ${d.name ?? null}, ${d.scope ?? null}, ${d.affiliateId ?? null}::uuid,
    ${d.category ?? null}, ${d.kind}, ${d.kind === "percentage" ? d.rate : null}::int, ${d.kind === "fixed" ? d.amount : null}::bigint,
    ${d.appliesTo}, ${d.cap}::bigint, ${d.minBase}::bigint, ${d.effectiveFrom}::date, ${d.note}) as id`;

type Ctx = { actor: StaffActor; orgId: string };
type Row = Record<string, unknown> | undefined;
type Op = { permission: Permission; schema: z.ZodType; run: (c: Ctx, d: unknown) => SQL; ok: string; to: (r: Row, d: unknown, back: string) => string };
const op = <S extends z.ZodType>(o: { permission: Permission; schema: S; run: (c: Ctx, d: z.output<S>) => SQL; ok: string; to: (r: Row, d: z.output<S>, back: string) => string }): Op =>
  o as unknown as Op;
const DIR = "app/affiliates/directory";

const RULES = "app/affiliates/rules";
const optUuid = z.preprocess((v) => v ?? "", z.union([z.literal(""), z.uuid()])).transform((v) => (v === "" ? null : v));

const REF = "app/affiliates/referrals";
const code = z.preprocess((v) => String(v ?? "").trim().toUpperCase(), z.string().regex(/^[A-Z0-9][A-Z0-9-]{2,19}$/));
const optDate = z.preprocess((v) => v ?? "", z.union([z.literal(""), date])).transform((v) => (v === "" ? null : v));

const signedMoney = z.preprocess((v) => String(v ?? "").trim(), z.string()).transform((v, ctx) => {
  const neg = v.startsWith("-");
  try {
    const m = parseMajor(neg ? v.slice(1) : v.replace(/^\+/, ""), "AED").amountMinor;
    if (m <= 0n) throw new Error("zero");
    return (neg ? -m : m).toString();
  } catch { ctx.addIssue({ code: "custom", message: "money" }); return z.NEVER; }
});

const PAYOUTS = "app/affiliates/payouts";
const pay = (id: string) => `${PAYOUTS}/${id}`;

const PARTNERS = "app/affiliates/partners";
const VOUCHERS = "app/affiliates/vouchers";
const website = z.preprocess((v) => String(v ?? "").trim(), z.union([z.literal(""), z.string().regex(/^https:\/\/[^\s]{3,250}$/)])).transform((v) => (v === "" ? null : v));
const partnerFields = {
  name: z.string().trim().min(2).max(120), kind: z.enum(["voucher_program", "booking_platform", "discount_program", "corporate", "other"]),
  contactName: optText(120), phone, email, website, agreementStart: optDate, agreementEnd: optDate, terms: optText(4000),
};
const optInt = (min: number, max: number) => z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().int().min(min).max(max).nullable());

const OPS: Record<string, Op> = {
  "partner.create": op({
    permission: "partners.manage", schema: z.object(partnerFields),
    run: (c, d) => sql`insert into app.partners (organization_id, name, kind, contact_name, phone, email, website, agreement_start, agreement_end, terms, created_by)
      values (${c.orgId}::uuid, ${d.name}, ${d.kind}, ${d.contactName}, ${d.phone}, ${d.email}, ${d.website}, ${d.agreementStart}::date,
              ${d.agreementEnd}::date, ${d.terms}, ${c.actor.userId}::uuid) returning id`,
    ok: "partnerCreated", to: () => PARTNERS,
  }),
  "partner.update": op({
    permission: "partners.manage", schema: z.object({ partnerId: uuid, ...partnerFields }),
    run: (c, d) => sql`update app.partners set name = ${d.name}, kind = ${d.kind}, contact_name = ${d.contactName}, phone = ${d.phone}, email = ${d.email},
      website = ${d.website}, agreement_start = ${d.agreementStart}::date, agreement_end = ${d.agreementEnd}::date, terms = ${d.terms}
      where id = ${d.partnerId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: () => PARTNERS,
  }),
  "partner.status": op({
    permission: "partners.manage", schema: z.object({ partnerId: uuid, status: z.enum(["active", "paused", "ended"]) }),
    run: (c, d) => sql`update app.partners set status = ${d.status} where id = ${d.partnerId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: () => PARTNERS,
  }),
  "offer.create": op({
    permission: "partners.manage",
    schema: z.object({ partnerId: uuid, titleEn: z.string().trim().min(2).max(120), titleAr: optText(120),
      offerType: z.enum(["percent_discount", "fixed_discount", "two_for_one", "free_item", "special_price"]), percent: percentBps, value: money(true),
      partnerPays: money(true), requiresCode: z.preprocess((v) => v === "on" || v === "1" || v === "true", z.boolean()),
      validFrom: optDate, validTo: optDate, maxRedemptions: optInt(1, 1000000), terms: optText(2000) })
      .refine((d) => (d.offerType === "percent_discount") === (d.percent != null))
      .refine((d) => !["fixed_discount", "special_price"].includes(d.offerType) || d.value != null),
    run: (c, d) => sql`insert into app.partner_offers (organization_id, partner_id, title_en, title_ar, offer_type, percent_bps, value_minor,
      partner_pays_minor, requires_code, valid_from, valid_to, max_redemptions, terms, created_by)
      values (${c.orgId}::uuid, ${d.partnerId}::uuid, ${d.titleEn}, ${d.titleAr}, ${d.offerType}, ${d.offerType === "percent_discount" ? d.percent : null}::int,
              ${d.value}::bigint, ${d.partnerPays}::bigint, ${d.requiresCode}, ${d.validFrom}::date, ${d.validTo}::date, ${d.maxRedemptions}::int, ${d.terms},
              ${c.actor.userId}::uuid) returning id`,
    ok: "offerCreated", to: () => VOUCHERS,
  }),
  "offer.active": op({
    permission: "partners.manage", schema: z.object({ offerId: uuid, active: z.enum(["0", "1"]) }),
    run: (c, d) => sql`update app.partner_offers set active = ${d.active === "1"} where id = ${d.offerId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: () => VOUCHERS,
  }),
  "voucher.redeem": op({
    permission: "vouchers.redeem",
    schema: z.object({ offerId: uuid, code: z.preprocess((v) => String(v ?? "").trim().toUpperCase(), z.union([z.literal(""), z.string().regex(/^[A-Z0-9][A-Z0-9-]{2,39}$/)])),
      reference: z.preprocess((v) => String(v ?? "").trim().toUpperCase(), z.union([z.literal(""), z.string().regex(/^BK-[0-9]{6}-[A-Z0-9]{5}$/)])),
      customerName: optText(120), customerPhone: phone, discount: money(true), note: optText(300) }),
    run: (c, d) => sql`select app.redeem_partner_voucher(${c.orgId}::uuid, ${d.offerId}::uuid, ${d.code || null}, ${d.reference || null},
      ${d.customerName}, ${d.customerPhone}, ${d.discount}::bigint, ${d.note}) as id`,
    ok: "voucherRedeemed", to: () => VOUCHERS,
  }),
  "voucher.void": op({
    permission: "partners.manage", schema: z.object({ redemptionId: uuid, reason: z.string().trim().min(3).max(500) }),
    run: (_c, d) => sql`select app.void_voucher_redemption(${d.redemptionId}::uuid, ${d.reason}) as id`,
    ok: "voucherVoided", to: () => VOUCHERS,
  }),
  "payout.create": op({
    permission: "payouts.request", schema: z.object({ affiliateId: uuid, periodEnd: date }),
    run: (c, d) => sql`select app.create_affiliate_payout(${c.orgId}::uuid, ${d.affiliateId}::uuid, ${d.periodEnd}::date) as id`,
    ok: "payoutCreated", to: (r) => pay(String(r?.id)),
  }),
  "payout.prepareMonth": op({
    permission: "payouts.request", schema: z.object({ periodEnd: date }),
    run: (c, d) => sql`select app.prepare_monthly_payouts(${c.orgId}::uuid, ${d.periodEnd}::date) as id`,
    ok: "payoutsPrepared", to: () => PAYOUTS,
  }),
  "payout.approve": op({
    permission: "payouts.approve", schema: z.object({ payoutId: uuid }),
    run: (_c, d) => sql`select app.approve_affiliate_payout(${d.payoutId}::uuid) as id`,
    ok: "payoutApproved", to: (_r, d) => pay(d.payoutId),
  }),
  "payout.paid": op({
    permission: "payouts.approve",
    schema: z.object({ payoutId: uuid, method: z.enum(["bank_transfer", "cash", "cheque", "other"]), reference: optText(120), paidOn: date }),
    run: (_c, d) => sql`select app.mark_affiliate_payout_paid(${d.payoutId}::uuid, ${d.method}, ${d.reference}, ${d.paidOn}::date) as id`,
    ok: "payoutPaid", to: (_r, d) => pay(d.payoutId),
  }),
  "payout.cancel": op({
    permission: "payouts.request", schema: z.object({ payoutId: uuid, reason: z.string().trim().min(3).max(500) }),
    run: (_c, d) => sql`select app.cancel_affiliate_payout(${d.payoutId}::uuid, ${d.reason}) as id`,
    ok: "payoutCancelled", to: (_r, d) => pay(d.payoutId),
  }),
  "payout.minimum": op({
    permission: "payouts.approve", schema: z.object({ minimum: z.preprocess((v) => String(v ?? "").trim() || "0", z.string()).transform((v, ctx) => {
      try { const m = parseMajor(v, "AED").amountMinor; if (m < 0n) throw new Error("neg"); return m.toString(); } catch { ctx.addIssue({ code: "custom", message: "money" }); return z.NEVER; }
    }) }),
    run: (c, d) => sql`select app.set_min_payout(${c.orgId}::uuid, ${d.minimum}::bigint) as id`,
    ok: "saved", to: () => PAYOUTS,
  }),
  "commission.approve": op({
    permission: "commissions.approve", schema: z.object({ commissionId: uuid }),
    run: (_c, d) => sql`select app.decide_commission(${d.commissionId}::uuid, true, null) as id`,
    ok: "commissionApproved", to: (_r, _d, back) => back,
  }),
  "commission.reject": op({
    permission: "commissions.approve", schema: z.object({ commissionId: uuid, reason: z.string().trim().min(3).max(500) }),
    run: (_c, d) => sql`select app.decide_commission(${d.commissionId}::uuid, false, ${d.reason}) as id`,
    ok: "commissionRejected", to: (_r, _d, back) => back,
  }),
  "commission.approveAll": op({
    permission: "commissions.approve",
    schema: z.object({ ids: z.preprocess((v) => String(v ?? "").split(",").filter(Boolean), z.array(z.uuid()).min(1).max(300)) }),
    run: (c, d) => sql`select app.approve_commissions(${c.orgId}::uuid, ${`{${d.ids.join(",")}}`}::uuid[]) as id`,
    ok: "commissionsApproved", to: (_r, _d, back) => back,
  }),
  "commission.adjust": op({
    permission: "commissions.approve", schema: z.object({ commissionId: uuid, amount: signedMoney, reason: z.string().trim().min(3).max(500) }),
    run: (_c, d) => sql`select app.adjust_commission(${d.commissionId}::uuid, ${d.amount}::bigint, ${d.reason}) as id`,
    ok: "commissionAdjusted", to: (_r, _d, back) => back,
  }),
  "link.create": op({
    permission: "affiliates.manage", schema: z.object({ affiliateId: uuid, code, campaign: optText(80), expiresOn: optDate }),
    run: (c, d) => sql`insert into app.affiliate_links (organization_id, affiliate_id, code, campaign, expires_on, created_by)
      values (${c.orgId}::uuid, ${d.affiliateId}::uuid, ${d.code}, ${d.campaign}, ${d.expiresOn}::date, ${c.actor.userId}::uuid) returning id`,
    ok: "codeCreated", to: () => REF,
  }),
  "link.active": op({
    permission: "affiliates.manage", schema: z.object({ linkId: uuid, active: z.enum(["0", "1"]) }),
    run: (c, d) => sql`update app.affiliate_links set active = ${d.active === "1"} where id = ${d.linkId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: () => REF,
  }),
  "referral.record": op({
    permission: "referrals.record",
    schema: z.object({ reference: z.preprocess((v) => String(v ?? "").trim().toUpperCase(), z.string().regex(/^BK-[0-9]{6}-[A-Z0-9]{5}$/)), code, note: optText(300) }),
    run: (c, d) => sql`select app.record_booking_referral(${c.orgId}::uuid, ${d.reference}, ${d.code}, ${d.note}) as id`,
    ok: "referralRecorded", to: () => REF,
  }),
  "referral.remove": op({
    permission: "affiliates.manage", schema: z.object({ referralId: uuid, reason: z.string().trim().min(3).max(500) }),
    run: (_c, d) => sql`select app.remove_booking_referral(${d.referralId}::uuid, ${d.reason}) as id`,
    ok: "referralRemoved", to: () => REF,
  }),
  "rule.create": op({
    permission: "commissions.approve",
    schema: z.object({ name: z.string().trim().min(2).max(80), scope: z.enum(["global", "category", "affiliate"]), affiliateId: optUuid,
      category: z.preprocess((v) => v || null, z.enum(AFFILIATE_CATEGORIES).nullable()), ...ruleTerms })
      .refine(termsOk).refine((d) => (d.scope !== "affiliate" || d.affiliateId) && (d.scope !== "category" || d.category)),
    run: (c, d) => saveRule(c, null, d),
    ok: "ruleSaved", to: () => RULES,
  }),
  "rule.version": op({
    permission: "commissions.approve", schema: z.object({ ruleId: uuid, ...ruleTerms }).refine(termsOk),
    run: (c, d) => saveRule(c, d.ruleId, d),
    ok: "ruleVersioned", to: () => RULES,
  }),
  "rule.active": op({
    permission: "commissions.approve", schema: z.object({ ruleId: uuid, active: z.enum(["0", "1"]) }),
    run: (_c, d) => sql`select app.set_commission_rule_active(${d.ruleId}::uuid, ${d.active === "1"}) as id`,
    ok: "saved", to: () => RULES,
  }),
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
