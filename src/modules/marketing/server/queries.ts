import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";

/** Marketing & communications read models (D-059). RLS does the scoping; queries also filter by organization. */
type Row = Record<string, unknown>;
const run = (actor: StaffActor, q: SQL) => asCurrentUser(actor.claims, async (tx) => (await tx.execute(q)) as unknown as Row[]);
const org = (a: StaffActor) => sql`${a.organization.organizationId}::uuid`;
const str = (v: unknown) => (v == null ? null : String(v));
const iso = (v: unknown) => new Date(String(v)).toISOString();

export type DeskChannel = "whatsapp" | "email";

export interface DeskMessage {
  id: string; direction: string; channel: string; subject: string | null; body: string; createdAt: string; staffName: string | null;
  campaignId: string | null; automationKey: string | null;
}
export interface Thread {
  key: string; name: string | null; phone: string | null; email: string | null; customerId: string | null; academyName: string | null;
  last: DeskMessage; count: number; inbound: number;
}

/** Conversations on one channel, grouped by phone (WhatsApp) or e-mail address (email), newest first. */
export async function listThreads(actor: StaffActor, channel: DeskChannel, q?: string) {
  const keyExpr = channel === "whatsapp" ? sql`c.contact_phone` : sql`lower(c.contact_email)`;
  const rows = await run(actor, sql`
    with m as (
      select c.*, ${keyExpr} as k, row_number() over (partition by ${keyExpr} order by c.created_at desc) as rn,
             count(*) over (partition by ${keyExpr}) as n,
             count(*) filter (where c.direction = 'inbound') over (partition by ${keyExpr}) as n_in
        from app.communications c
       where c.organization_id = ${org(actor)} and c.channel = ${channel} and ${keyExpr} is not null)
    select m.*, cu.full_name as customer_name, a.name_en as academy_name, p.full_name as staff_name
      from m left join app.customers cu on cu.id = m.customer_id left join app.academies a on a.id = m.academy_id
      left join app.profiles p on p.id = m.created_by
     where m.rn = 1
       ${q ? sql`and (coalesce(m.contact_name,'') ilike ${"%" + q + "%"} or coalesce(cu.full_name,'') ilike ${"%" + q + "%"} or m.k ilike ${"%" + q + "%"})` : sql``}
     order by m.created_at desc limit 100`);
  return rows.map((r): Thread => ({
    key: String(r.k), name: str(r.customer_name) ?? str(r.contact_name), phone: str(r.contact_phone), email: str(r.contact_email),
    customerId: str(r.customer_id), academyName: str(r.academy_name), count: Number(r.n), inbound: Number(r.n_in),
    last: { id: String(r.id), direction: String(r.direction), channel: String(r.channel), subject: str(r.subject), body: String(r.body),
      createdAt: iso(r.created_at), staffName: str(r.staff_name), campaignId: str(r.campaign_id), automationKey: str(r.automation_key) },
  }));
}

/** Every message on one channel with one phone / e-mail address, oldest first (a conversation). */
export async function threadMessages(actor: StaffActor, channel: DeskChannel, key: string) {
  const rows = await run(actor, sql`
    select c.*, p.full_name as staff_name from app.communications c left join app.profiles p on p.id = c.created_by
     where c.organization_id = ${org(actor)} and c.channel = ${channel}
       and ${channel === "whatsapp" ? sql`c.contact_phone = ${key}` : sql`lower(c.contact_email) = lower(${key})`}
     order by c.created_at asc limit 300`);
  return rows.map((r): DeskMessage => ({ id: String(r.id), direction: String(r.direction), channel: String(r.channel), subject: str(r.subject),
    body: String(r.body), createdAt: iso(r.created_at), staffName: str(r.staff_name), campaignId: str(r.campaign_id), automationKey: str(r.automation_key) }));
}

export async function deskStats(actor: StaffActor, channel: DeskChannel) {
  const [r] = await run(actor, sql`
    select count(*) filter (where direction = 'outbound' and created_at > now() - interval '7 days')::int as out7,
           count(*) filter (where direction = 'inbound' and created_at > now() - interval '7 days')::int as in7,
           count(distinct coalesce(customer_id::text, contact_phone, lower(contact_email))) filter (where created_at > now() - interval '30 days')::int as people30
      from app.communications where organization_id = ${org(actor)} and channel = ${channel}`);
  return { out7: Number(r?.out7 ?? 0), in7: Number(r?.in7 ?? 0), people30: Number(r?.people30 ?? 0) };
}

export interface Recipient { kind: "customer" | "contact"; id: string; name: string; phone: string | null; email: string | null; consent: boolean; academyName: string | null }

/** People staff can write to: customers (with consent flag) and academy contacts. Needs customers.read / communications.read. */
export async function recipients(actor: StaffActor, channel: DeskChannel) {
  const has = channel === "whatsapp" ? sql`phone is not null` : sql`email is not null`;
  const customers = await run(actor, sql`select id, full_name, phone, email, marketing_consent from app.customers
    where organization_id = ${org(actor)} and status = 'active' and ${has} order by lower(full_name) limit 1000`).catch(() => [] as Row[]);
  const contacts = await run(actor, sql`select c.id, c.full_name, c.phone, c.email, a.name_en from app.academy_contacts c join app.academies a on a.id = c.academy_id
    where c.organization_id = ${org(actor)} and c.archived_at is null and ${channel === "whatsapp" ? sql`c.phone is not null` : sql`c.email is not null`}
    order by lower(a.name_en), lower(c.full_name) limit 1000`).catch(() => [] as Row[]);
  return [
    ...customers.map((r): Recipient => ({ kind: "customer", id: String(r.id), name: String(r.full_name), phone: str(r.phone), email: str(r.email), consent: Boolean(r.marketing_consent), academyName: null })),
    ...contacts.map((r): Recipient => ({ kind: "contact", id: String(r.id), name: String(r.full_name), phone: str(r.phone), email: str(r.email), consent: true, academyName: str(r.name_en) })),
  ];
}

// ---------------------------------------------------------------- coupons
export interface CouponRow {
  id: string; code: string; name: string; kind: string; percentBps: number | null; amountMinor: string | null; capMinor: string | null;
  minBookingMinor: string | null; validFrom: string | null; validTo: string | null; maxUses: number | null; maxUsesPerCustomer: number | null;
  active: boolean; notes: string | null; uses: number; discountMinor: string; bookingsMinor: string; lastUsed: string | null;
}
export async function listCoupons(actor: StaffActor) {
  const rows = await run(actor, sql`
    select c.*, count(r.id) filter (where r.voided_at is null)::int as uses,
           coalesce(sum(r.discount_minor) filter (where r.voided_at is null), 0)::bigint as discount,
           coalesce(sum(r.booking_minor) filter (where r.voided_at is null), 0)::bigint as bookings,
           max(r.redeemed_at) filter (where r.voided_at is null) as last_used
      from app.coupons c left join app.coupon_redemptions r on r.coupon_id = c.id
     where c.organization_id = ${org(actor)} group by c.id order by c.active desc, c.created_at desc`);
  const d = (v: unknown) => (v ? String(v).slice(0, 10) : null);
  return rows.map((r): CouponRow => ({
    id: String(r.id), code: String(r.code), name: String(r.name), kind: String(r.kind), percentBps: r.percent_bps == null ? null : Number(r.percent_bps),
    amountMinor: str(r.amount_minor), capMinor: str(r.cap_minor), minBookingMinor: str(r.min_booking_minor), validFrom: d(r.valid_from), validTo: d(r.valid_to),
    maxUses: r.max_uses == null ? null : Number(r.max_uses), maxUsesPerCustomer: r.max_uses_per_customer == null ? null : Number(r.max_uses_per_customer),
    active: Boolean(r.active), notes: str(r.notes), uses: Number(r.uses), discountMinor: String(r.discount), bookingsMinor: String(r.bookings),
    lastUsed: r.last_used ? iso(r.last_used) : null,
  }));
}

export async function listCouponRedemptions(actor: StaffActor, limit = 50) {
  const rows = await run(actor, sql`
    select r.*, c.code, c.name, b.reference, b.contact_name, p.full_name as staff_name
      from app.coupon_redemptions r join app.coupons c on c.id = r.coupon_id join app.bookings b on b.id = r.booking_id
      left join app.profiles p on p.id = r.redeemed_by
     where r.organization_id = ${org(actor)} order by r.redeemed_at desc limit ${limit}`);
  return rows.map((r) => ({
    id: String(r.id), code: String(r.code), name: String(r.name), reference: String(r.reference), customer: str(r.contact_name), phone: str(r.customer_phone),
    bookingMinor: String(r.booking_minor), discountMinor: String(r.discount_minor), redeemedAt: iso(r.redeemed_at), staffName: str(r.staff_name),
    voided: r.voided_at != null, voidReason: str(r.void_reason),
  }));
}

export interface PromoRule { resource: string; days: number[]; start: string; end: string; wasMinor: string; nowMinor: string; slotMinutes: number }
export interface PromotionRow {
  id: string; name: string; kind: string; percentBps: number | null; priceMinor: string | null; weekdays: number[]; start: string; end: string;
  validFrom: string; validTo: string; resources: string[]; status: string; endedAt: string | null; endReason: string | null; notes: string | null;
  rules: PromoRule[]; bookings: number; slots: number; revenueMinor: string; discountMinor: string;
}
const hhmm = (v: unknown) => String(v).slice(0, 5);
const smallints = (v: unknown) => (Array.isArray(v) ? v.map(Number) : String(v ?? "").replace(/[{}]/g, "").split(",").filter(Boolean).map(Number));

/** Promotions with the price changes they made ("was → now") and what was booked at the promotional price. */
export async function listPromotions(actor: StaffActor) {
  const [promos, rules, results] = await Promise.all([
    run(actor, sql`
      select p.*, array(select coalesce(f.code, '?') from unnest(p.resource_ids) x left join app.facility_resources f on f.id = x order by f.code) as codes
        from app.promotions p where p.organization_id = ${org(actor)} order by (p.status = 'active') desc, p.valid_from desc, p.created_at desc limit 100`),
    run(actor, sql`
      select pr.promotion_id, f.code, f.slot_minutes, pr.weekdays, pr.start_time, pr.end_time, pr.price_per_slot_minor as now_minor, base.price_per_slot_minor as was_minor
        from app.pricing_rules pr join app.pricing_rules base on base.id = pr.promotion_base_rule_id join app.facility_resources f on f.id = pr.resource_id
       where pr.organization_id = ${org(actor)} and pr.promotion_id is not null order by f.code, pr.start_time`),
    run(actor, sql`select * from app.promotion_results(${org(actor)})`),
  ]);
  return promos.map((p): PromotionRow => {
    const r = results.find((x) => x.promotion_id === p.id);
    return {
      id: String(p.id), name: String(p.name), kind: String(p.kind), percentBps: p.percent_bps == null ? null : Number(p.percent_bps), priceMinor: str(p.price_minor),
      weekdays: smallints(p.weekdays), start: hhmm(p.start_time), end: hhmm(p.end_time), validFrom: String(p.valid_from).slice(0, 10),
      validTo: String(p.valid_to).slice(0, 10), resources: (p.codes as string[]) ?? [], status: String(p.status), endedAt: p.ended_at ? iso(p.ended_at) : null,
      endReason: str(p.end_reason), notes: str(p.notes),
      rules: rules.filter((x) => x.promotion_id === p.id).map((x) => ({ resource: String(x.code), days: smallints(x.weekdays), start: hhmm(x.start_time),
        end: hhmm(x.end_time), wasMinor: String(x.was_minor), nowMinor: String(x.now_minor), slotMinutes: Number(x.slot_minutes) })),
      bookings: Number(r?.bookings ?? 0), slots: Number(r?.slots ?? 0), revenueMinor: String(r?.revenue_minor ?? 0), discountMinor: String(r?.discount_minor ?? 0),
    };
  });
}

/** Bookable pitches with their normal (non-promotional) price range, for choosing promotion targets. */
export async function promotionTargets(actor: StaffActor) {
  const rows = await run(actor, sql`
    select f.id, f.code, f.name_en, f.name_ar, f.slot_minutes, min(pr.price_per_slot_minor) as lo, max(pr.price_per_slot_minor) as hi
      from app.facility_resources f join app.pricing_rules pr on pr.resource_id = f.id and pr.status = 'active' and pr.promotion_id is null
     where f.organization_id = ${org(actor)} and f.status = 'active' group by f.id order by f.code`);
  return rows.map((r) => ({ id: String(r.id), code: String(r.code), nameEn: String(r.name_en), nameAr: String(r.name_ar), slotMinutes: Number(r.slot_minutes),
    loMinor: String(r.lo), hiMinor: String(r.hi) }));
}

export type Segment = "all" | "members" | "new" | "regulars" | "at_risk" | "lapsed" | "birthdays";
export const SEGMENTS: Segment[] = ["all", "members", "new", "regulars", "at_risk", "lapsed", "birthdays"];
export interface CampaignRow {
  id: string; name: string; channel: "whatsapp" | "email"; segment: Segment; subject: string | null; body: string; couponId: string | null;
  couponCode: string | null; status: string; closedAt: string | null; createdAt: string; createdBy: string | null;
  messaged: number; booked: number; bookingsMinor: string; couponUses: number;
}

/** Campaigns with their results (messages logged, recipients who booked within 14 days, value, coupon uses). */
export async function listCampaigns(actor: StaffActor, id?: string) {
  const rows = await run(actor, sql`
    select k.*, c.code as coupon_code, p.full_name as staff_name, r.messaged, r.booked, r.bookings_minor, r.coupon_uses
      from app.campaigns k left join app.coupons c on c.id = k.coupon_id left join app.profiles p on p.id = k.created_by
      left join app.campaign_results(${org(actor)}) r on r.campaign_id = k.id
     where k.organization_id = ${org(actor)} ${id ? sql`and k.id = ${id}::uuid` : sql``}
     order by (k.status = 'active') desc, k.created_at desc limit 100`);
  return rows.map((r): CampaignRow => ({
    id: String(r.id), name: String(r.name), channel: r.channel as CampaignRow["channel"], segment: r.segment as Segment, subject: str(r.subject),
    body: String(r.body), couponId: str(r.coupon_id), couponCode: str(r.coupon_code), status: String(r.status), closedAt: r.closed_at ? iso(r.closed_at) : null,
    createdAt: iso(r.created_at), createdBy: str(r.staff_name), messaged: Number(r.messaged ?? 0), booked: Number(r.booked ?? 0),
    bookingsMinor: String(r.bookings_minor ?? 0), couponUses: Number(r.coupon_uses ?? 0),
  }));
}

export async function segmentSizes(actor: StaffActor, channel: DeskChannel) {
  const rows = await run(actor, sql`select * from app.segment_sizes(${org(actor)}, ${channel})`);
  return Object.fromEntries(rows.map((r) => [String(r.segment), Number(r.customers)])) as Record<Segment, number>;
}

/** Recipients of one campaign (needs marketing.manage: names and numbers of consenting customers). */
export async function campaignRecipients(actor: StaffActor, id: string) {
  const rows = await run(actor, sql`select * from app.campaign_recipients(${id}::uuid)`);
  return rows.map((r) => ({ customerId: String(r.customer_id), name: String(r.full_name), phone: str(r.phone), email: str(r.email),
    messageId: str(r.message_id), messagedAt: r.messaged_at ? iso(r.messaged_at) : null, body: str(r.message_body), bookedAfter: Boolean(r.booked_after) }));
}

export type AutomationKind = "booking_reminder" | "thank_you" | "membership_expiring" | "win_back" | "birthday";
export const AUTOMATION_KINDS: AutomationKind[] = ["booking_reminder", "thank_you", "membership_expiring", "win_back", "birthday"];

/** Saved automation rules plus counts (due now, sent / skipped in 30 days). */
export async function automationOverview(actor: StaffActor) {
  const [rules, counts] = await Promise.all([
    run(actor, sql`select r.*, c.code as coupon_code, p.full_name as staff_name from app.automation_rules r left join app.coupons c on c.id = r.coupon_id
      left join app.profiles p on p.id = r.updated_by where r.organization_id = ${org(actor)}`),
    run(actor, sql`select * from app.automation_counts(${org(actor)})`),
  ]);
  return AUTOMATION_KINDS.map((kind) => {
    const r = rules.find((x) => x.kind === kind);
    const c = counts.find((x) => x.kind === kind);
    return { kind, saved: Boolean(r), enabled: Boolean(r?.enabled), body: str(r?.body), couponId: str(r?.coupon_id), couponCode: str(r?.coupon_code),
      updatedAt: r?.updated_at ? iso(r.updated_at) : null, updatedBy: str(r?.staff_name),
      due: Number(c?.due ?? 0), sent30: Number(c?.sent_30 ?? 0), skipped30: Number(c?.skipped_30 ?? 0) };
  });
}

/** Messages due now (names / numbers: marketing.manage or communications.manage). */
export async function automationQueue(actor: StaffActor) {
  const rows = await run(actor, sql`select * from app.automation_queue(${org(actor)})`);
  return rows.map((r) => ({ key: String(r.automation_key), kind: String(r.kind) as AutomationKind, customerId: str(r.customer_id), name: str(r.contact_name),
    phone: String(r.phone), context: str(r.context), body: String(r.body) }));
}

/** The automated message just logged (to open it in WhatsApp). */
export async function automationMessage(actor: StaffActor, id: string) {
  const [r] = await run(actor, sql`select * from app.automation_message(${org(actor)}, ${id}::uuid)`);
  return r ? { phone: String(r.phone), body: String(r.body), name: str(r.contact_name) } : null;
}

export type RetentionGroup = "at_risk" | "lapsed" | "active" | "never" | "top";
export const RETENTION_GROUPS: RetentionGroup[] = ["at_risk", "lapsed", "active", "never", "top"];

export async function retentionSummary(actor: StaffActor) {
  const [s] = await run(actor, sql`select * from app.retention_summary(${org(actor)})`);
  const n = (k: string) => Number(s?.[k] ?? 0);
  return { customers: n("customers"), visited: n("visited"), active: n("active"), atRisk: n("at_risk"), lapsed: n("lapsed"), never: n("never"),
    repeaters: n("repeaters"), visits90: n("visits_90"), spend90Minor: String(s?.spend_90_minor ?? 0) };
}

export async function retentionCohorts(actor: StaffActor) {
  const rows = await run(actor, sql`select * from app.retention_cohorts(${org(actor)})`);
  return rows.map((r) => ({ month: String(r.cohort).slice(0, 7), size: Number(r.size), m1: Number(r.m1), m2: Number(r.m2), m3: Number(r.m3) }));
}

export async function retentionCustomers(actor: StaffActor, group: RetentionGroup) {
  const rows = await run(actor, sql`select * from app.retention_customers(${org(actor)}, ${group})`);
  return rows.map((r) => ({ id: String(r.customer_id), name: String(r.full_name), phone: str(r.phone), consent: Boolean(r.marketing_consent),
    visits: Number(r.visits_total), visits90: Number(r.visits_90), lastVisit: r.last_visit ? iso(r.last_visit) : null, spendMinor: String(r.spend_minor) }));
}
