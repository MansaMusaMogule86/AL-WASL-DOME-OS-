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

/** Customers & memberships actions (D-052): one dispatcher, a Zod schema per op, SQL re-checks every permission. */
const uuid = z.uuid();
const optText = (max: number) => z.preprocess((v) => v ?? "", z.string().trim().max(max)).transform((v) => (v === "" ? null : v));
const phone = z.preprocess((v) => v ?? "", z.string().trim()).transform((v) => v.replace(/[\s-]/g, ""))
  .pipe(z.union([z.literal(""), z.string().regex(/^\+[1-9][0-9]{6,14}$/)])).transform((v) => (v === "" ? null : v));
const email = z.preprocess((v) => v ?? "", z.string().trim().toLowerCase())
  .pipe(z.union([z.literal(""), z.email().max(254)])).transform((v) => (v === "" ? null : v));
const date = z.string().refine((v) => { try { parseBusinessDate(v); return true; } catch { return false; } });
const optDate = z.preprocess((v) => v ?? "", z.union([z.literal(""), date])).transform((v) => (v === "" ? null : v));
const reason = z.string().trim().min(3).max(500);
const checkbox = z.preprocess((v) => v === "on" || v === "1", z.boolean());
const optMoney = z.preprocess((v) => v ?? "", z.string().trim()).transform((v, ctx) => {
  if (v === "") return null;
  try { return parseMajor(v, "AED").amountMinor.toString(); } catch { ctx.addIssue({ code: "custom", message: "money" }); return z.NEVER; }
});
const small = (max: number) => z.coerce.number().int().min(0).max(max);

type Ctx = { actor: StaffActor; orgId: string };
type Row = Record<string, unknown> | undefined;
type Op = { permission: Permission; schema: z.ZodType; run: (c: Ctx, d: unknown) => SQL; ok: string; to: (r: Row, d: unknown) => string; emptyError?: string };
const op = <S extends z.ZodType>(o: { permission: Permission; schema: S; run: (c: Ctx, d: z.output<S>) => SQL; ok: string; to: (r: Row, d: z.output<S>) => string; emptyError?: string }): Op =>
  o as unknown as Op;

const customerFields = { fullName: z.string().trim().min(2).max(120), phone, email, dob: optDate, notes: optText(2000), consent: checkbox };

const OPS: Record<string, Op> = {
  "customer.create": op({
    permission: "customers.manage", schema: z.object(customerFields),
    run: (c, d) => sql`insert into app.customers (organization_id, full_name, phone, email, date_of_birth, notes, marketing_consent, consent_at, created_by)
      values (${c.orgId}::uuid, ${d.fullName}, ${d.phone}, ${d.email}, ${d.dob}::date, ${d.notes}, ${d.consent},
              ${d.consent ? sql`now()` : sql`null`}, ${c.actor.userId}::uuid) returning id`,
    ok: "customerCreated", to: (r) => `app/customers/${String(r?.id)}`,
  }),
  "customer.update": op({
    permission: "customers.manage", schema: z.object({ customerId: uuid, ...customerFields }),
    run: (c, d) => sql`update app.customers set full_name = ${d.fullName}, phone = ${d.phone}, email = ${d.email},
      date_of_birth = ${d.dob}::date, notes = ${d.notes}, marketing_consent = ${d.consent},
      consent_at = case when ${d.consent} then coalesce(consent_at, now()) else null end
      where id = ${d.customerId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: (_r, d) => `app/customers/${d.customerId}`,
  }),
  "customer.status": op({
    permission: "customers.manage", schema: z.object({ customerId: uuid, status: z.enum(["active", "archived"]) }),
    run: (c, d) => sql`update app.customers set status = ${d.status} where id = ${d.customerId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: (_r, d) => `app/customers/${d.customerId}`,
  }),
  "plan.create": op({
    permission: "memberships.manage",
    schema: z.object({ nameEn: z.string().trim().min(2).max(60), nameAr: optText(60), period: z.enum(["monthly", "yearly"]),
      price: optMoney, windowDays: small(90), hours: small(100), guests: small(100), memberGames: checkbox, partyPriority: checkbox,
      perksNote: optText(1000), color: z.preprocess((v) => v ?? "", z.string().regex(/^(#[0-9A-Fa-f]{6})?$/)).transform((v) => v || null) }),
    run: (c, d) => sql`insert into app.membership_plans (organization_id, name_en, name_ar, billing_period, price_minor, booking_window_days,
      free_hours_per_month, guest_passes_per_month, member_only_games, party_priority, perks_note, color)
      values (${c.orgId}::uuid, ${d.nameEn}, ${d.nameAr}, ${d.period}, ${d.price}::bigint, ${d.windowDays}, ${d.hours}, ${d.guests},
              ${d.memberGames}, ${d.partyPriority}, ${d.perksNote}, ${d.color}) returning id`,
    ok: "planCreated", to: () => "app/memberships",
  }),
  "plan.active": op({
    permission: "memberships.manage", schema: z.object({ planId: uuid, active: z.enum(["0", "1"]) }),
    run: (c, d) => sql`update app.membership_plans set active = ${d.active === "1"} where id = ${d.planId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: () => "app/memberships",
  }),
  "membership.issue": op({
    permission: "memberships.manage", schema: z.object({ customerId: uuid, planId: uuid, startsOn: date }),
    run: (_c, d) => sql`select app.issue_membership(${d.customerId}::uuid, ${d.planId}::uuid, ${d.startsOn}::date) as id`,
    ok: "membershipIssued", to: (_r, d) => `app/customers/${d.customerId}`,
  }),
  "membership.cancel": op({
    permission: "memberships.manage", schema: z.object({ customerId: uuid, membershipId: uuid, reason }),
    run: (_c, d) => sql`select app.cancel_membership(${d.membershipId}::uuid, ${d.reason})`,
    ok: "saved", to: (_r, d) => `app/customers/${d.customerId}`,
  }),
  "card.link": op({
    permission: "memberships.manage", schema: z.object({ customerId: uuid, membershipId: uuid, uid: z.string().trim().min(4).max(64) }),
    run: (_c, d) => sql`select app.link_membership_card(${d.membershipId}::uuid, ${d.uid})`,
    ok: "cardLinked", to: (_r, d) => `app/customers/${d.customerId}`,
  }),
  "card.block": op({
    permission: "memberships.manage", schema: z.object({ customerId: uuid, cardId: uuid, reason }),
    run: (_c, d) => sql`select app.block_membership_card(${d.cardId}::uuid, ${d.reason})`,
    ok: "saved", to: (_r, d) => `app/customers/${d.customerId}`,
  }),
  "perk.use": op({
    permission: "memberships.manage",
    schema: z.object({ customerId: uuid, membershipId: uuid, kind: z.enum(["free_hour", "guest_pass"]), quantity: z.coerce.number().int().min(1).max(10),
      note: optText(300), from: z.enum(["customer", "desk"]).default("customer"),
      card: z.preprocess((v) => v ?? "", z.string().trim().max(64).regex(/^[0-9A-Za-z:-]*$/)) }),
    run: (_c, d) => sql`select app.use_membership_perk(${d.membershipId}::uuid, ${d.kind}, ${d.quantity}, ${d.note})`,
    ok: "perkUsed", to: (_r, d) => (d.from === "desk" ? `app/memberships${d.card ? `?card=${encodeURIComponent(d.card)}` : ""}` : `app/customers/${d.customerId}`),
  }),
  "perk.void": op({
    permission: "memberships.manage", schema: z.object({ customerId: uuid, usageId: uuid, reason }),
    run: (_c, d) => sql`select app.void_membership_usage(${d.usageId}::uuid, ${d.reason})`,
    ok: "saved", to: (_r, d) => `app/customers/${d.customerId}`,
  }),

  "product.create": op({
    permission: "memberships.manage",
    schema: z.object({ nameEn: z.string().trim().min(2).max(80), nameAr: optText(80),
      kind: z.enum(["pitch_hours", "game_entries", "party", "other"]), sessions: z.coerce.number().int().min(1).max(200),
      validDays: z.coerce.number().int().min(1).max(730), price: optMoney }),
    run: (c, d) => sql`insert into app.package_products (organization_id, name_en, name_ar, kind, sessions, valid_days, price_minor)
      values (${c.orgId}::uuid, ${d.nameEn}, ${d.nameAr}, ${d.kind}, ${d.sessions}, ${d.validDays}, ${d.price}::bigint) returning id`,
    ok: "packageProductCreated", to: () => "app/packages",
  }),
  "product.active": op({
    permission: "memberships.manage", schema: z.object({ productId: uuid, active: z.enum(["0", "1"]) }),
    run: (c, d) => sql`update app.package_products set active = ${d.active === "1"} where id = ${d.productId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: () => "app/packages",
  }),
  "package.sell": op({
    permission: "memberships.manage", schema: z.object({ customerId: uuid, productId: uuid, startsOn: date }),
    run: (_c, d) => sql`select app.sell_package(${d.customerId}::uuid, ${d.productId}::uuid, ${d.startsOn}::date) as id`,
    ok: "packageSold", to: (_r, d) => `app/customers/${d.customerId}`,
  }),
  "package.redeem": op({
    permission: "memberships.manage",
    schema: z.object({ customerId: uuid, packageId: uuid, quantity: z.coerce.number().int().min(1).max(20), note: optText(300) }),
    run: (_c, d) => sql`select app.redeem_package(${d.packageId}::uuid, ${d.quantity}, ${d.note}) as left`,
    ok: "packageRedeemed", to: (_r, d) => `app/customers/${d.customerId}`,
  }),
  "package.void": op({
    permission: "memberships.manage", schema: z.object({ customerId: uuid, redemptionId: uuid, reason }),
    run: (_c, d) => sql`select app.void_package_redemption(${d.redemptionId}::uuid, ${d.reason})`,
    ok: "saved", to: (_r, d) => `app/customers/${d.customerId}`,
  }),
  "package.cancel": op({
    permission: "memberships.manage", schema: z.object({ customerId: uuid, packageId: uuid, reason }),
    run: (_c, d) => sql`select app.cancel_package(${d.packageId}::uuid, ${d.reason})`,
    ok: "saved", to: (_r, d) => `app/customers/${d.customerId}`,
  }),
  "guardian.add": op({
    permission: "customers.manage",
    schema: z.object({ customerId: uuid, role: z.enum(["guardian", "dependent"]), otherPhone: phone.refine((v) => v !== null),
      relation: z.enum(["parent", "guardian", "other"]), canPickUp: checkbox }),
    run: (c, d) => sql`insert into app.customer_guardians (organization_id, guardian_id, dependent_id, relation, can_pick_up, created_by)
      select ${c.orgId}::uuid,
             ${d.role === "dependent" ? sql`${d.customerId}::uuid` : sql`o.id`},
             ${d.role === "dependent" ? sql`o.id` : sql`${d.customerId}::uuid`},
             ${d.relation}, ${d.canPickUp}, ${c.actor.userId}::uuid
        from app.customers o where o.organization_id = ${c.orgId}::uuid and o.phone = ${d.otherPhone} returning id`,
    ok: "familyLinked", to: (_r, d) => `app/customers/${d.customerId}`, emptyError: "familyPhoneNotFound",
  }),
  "guardian.active": op({
    permission: "customers.manage", schema: z.object({ customerId: uuid, linkId: uuid, active: z.enum(["0", "1"]) }),
    run: (c, d) => sql`update app.customer_guardians set active = ${d.active === "1"} where id = ${d.linkId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: (_r, d) => `app/customers/${d.customerId}`,
  }),
};

const SAFE = /^app\/(customers|memberships|packages|guardians)(\/[0-9a-f-]{36}|\/card\/[0-9a-f-]{36})?$/;

function back(locale: string, target: string, status: Record<string, string>): never {
  const [path, query = ""] = target.split("?");
  const safe = SAFE.test(path ?? "") ? path : "app/customers";
  const qs = new URLSearchParams(query);
  for (const [k, v] of Object.entries(status)) qs.set(k, v);
  revalidatePath(`/${locale}/app`, "layout");
  redirect(`/${locale}/${safe}?${qs}`);
}

export async function customersAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const def = OPS[String(form.get("op"))];
  const actor = await authorize(locale, def?.permission ?? "customers.manage");
  const ret = String(form.get("back") ?? "app/customers");
  if (!def) back(locale, ret, { error: "validation" });
  if (!(await checkRateLimit("mutation", actor.userId))) back(locale, ret, { error: "rateLimited" });
  const input: Record<string, unknown> = Object.fromEntries([...form.entries()].filter(([k]) => !["locale", "op", "back"].includes(k) && !k.startsWith("$")));
  const parsed = def!.schema.safeParse(input);
  if (!parsed.success) back(locale, ret, { error: "validation" });
  let target = ret;
  let status: Record<string, string> = { ok: def!.ok };
  try {
    const rows = (await asCurrentUser(actor.claims, (tx) => tx.execute(def!.run({ actor, orgId: actor.organization.organizationId }, parsed.data)))) as unknown as Record<string, unknown>[];
    if (Array.isArray(rows) && rows.length === 0) status = { error: def!.emptyError ?? "sportsNotAllowed" };
    else target = def!.to(rows[0], parsed.data);
  } catch (e) {
    status = { error: errorKey(e) };
  }
  back(locale, target, status);
}
