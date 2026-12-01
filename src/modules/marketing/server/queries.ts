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
