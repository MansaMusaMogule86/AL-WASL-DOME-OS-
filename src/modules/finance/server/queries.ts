import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";

/** Finance read models (D-060). RLS scopes every row; queries also filter by organization. */
type Row = Record<string, unknown>;
const run = (actor: StaffActor, q: SQL) => asCurrentUser(actor.claims, async (tx) => (await tx.execute(q)) as unknown as Row[]);
const org = (a: StaffActor) => sql`${a.organization.organizationId}::uuid`;
const str = (v: unknown) => (v == null ? null : String(v));
const iso = (v: unknown) => new Date(String(v)).toISOString();
const day = (v: unknown) => (v == null ? null : String(v).slice(0, 10));
const minor = (v: unknown) => String(v ?? 0);

export interface PaymentRow {
  id: string; receiptNumber: string; method: string; amountMinor: string; currency: string; receivedOn: string; reference: string | null;
  notes: string | null; status: string; reversedReason: string | null; reversedAt: string | null; createdAt: string; staffName: string | null;
  payerKind: "booking" | "academy"; payerName: string | null; bookingId: string | null; bookingReference: string | null; academyId: string | null;
  customerId: string | null; phone: string | null;
}

const paymentSelect = sql`
  select p.*, pr.full_name as staff_name, b.reference as booking_reference, b.contact_name, b.contact_phone, ac.name_en as academy_name,
         cu.full_name as customer_name
    from app.payments p
    left join app.bookings b on b.id = p.booking_id left join app.academies ac on ac.id = p.academy_id
    left join app.customers cu on cu.id = p.customer_id left join app.profiles pr on pr.id = p.created_by`;
const toPayment = (p: Row): PaymentRow => ({
  id: String(p.id), receiptNumber: String(p.receipt_number), method: String(p.method), amountMinor: minor(p.amount_minor), currency: String(p.currency),
  receivedOn: String(day(p.received_on)), reference: str(p.reference), notes: str(p.notes), status: String(p.status), reversedReason: str(p.reversed_reason),
  reversedAt: p.reversed_at ? iso(p.reversed_at) : null, createdAt: iso(p.created_at), staffName: str(p.staff_name),
  payerKind: p.booking_id ? "booking" : "academy", payerName: str(p.customer_name) ?? str(p.contact_name) ?? str(p.academy_name),
  bookingId: str(p.booking_id), bookingReference: str(p.booking_reference), academyId: str(p.academy_id), customerId: str(p.customer_id),
  phone: str(p.contact_phone),
});

/** All payments (bookings and academies), newest first, optionally filtered. */
export async function listAllPayments(actor: StaffActor, f: { method?: string; from?: string; to?: string; q?: string } = {}) {
  const rows = await run(actor, sql`${paymentSelect}
     where p.organization_id = ${org(actor)}
       ${f.method ? sql`and p.method = ${f.method}` : sql``}
       ${f.from ? sql`and p.received_on >= ${f.from}::date` : sql``}
       ${f.to ? sql`and p.received_on <= ${f.to}::date` : sql``}
       ${f.q ? sql`and (p.receipt_number ilike ${"%" + f.q + "%"} or b.reference ilike ${"%" + f.q + "%"} or coalesce(b.contact_name, ac.name_en, '') ilike ${"%" + f.q + "%"})` : sql``}
     order by p.received_on desc, p.created_at desc limit 200`);
  return rows.map(toPayment);
}

export async function getPayment(actor: StaffActor, id: string) {
  const [p] = await run(actor, sql`${paymentSelect} where p.organization_id = ${org(actor)} and p.id = ${id}::uuid`);
  return p ? toPayment(p) : null;
}

/** Collected per method: today and this month (Dubai), recorded payments only. */
export async function paymentTotals(actor: StaffActor) {
  const rows = await run(actor, sql`
    select method,
           coalesce(sum(amount_minor) filter (where received_on = (now() at time zone 'Asia/Dubai')::date), 0)::bigint as today,
           coalesce(sum(amount_minor) filter (where date_trunc('month', received_on) = date_trunc('month', (now() at time zone 'Asia/Dubai')::date)), 0)::bigint as month,
           count(*) filter (where received_on = (now() at time zone 'Asia/Dubai')::date)::int as n_today
      from app.payments where organization_id = ${org(actor)} and status = 'recorded' group by method`);
  return rows.map((r) => ({ method: String(r.method), todayMinor: minor(r.today), monthMinor: minor(r.month), countToday: Number(r.n_today) }));
}

export interface BalanceRow {
  bookingId: string; reference: string; status: string; name: string | null; phone: string | null; start: string; resource: string;
  priceMinor: string; paidMinor: string; balanceMinor: string; paymentStatus: string;
}
/** Bookings with something left to pay: today and upcoming first, then recent past ones. */
export async function bookingsToCollect(actor: StaffActor, q?: string) {
  const rows = await run(actor, sql`
    select bb.*, f.code, lower(bb.period) as starts_at from app.booking_balances bb join app.facility_resources f on f.id = bb.resource_id
     where bb.organization_id = ${org(actor)} and bb.balance_minor > 0
       and bb.status in ('held','pending_payment','confirmed','checked_in','completed')
       and lower(bb.period) > now() - interval '30 days'
       ${q ? sql`and (bb.reference ilike ${"%" + q + "%"} or coalesce(bb.contact_name, '') ilike ${"%" + q + "%"} or coalesce(bb.contact_phone, '') ilike ${"%" + q + "%"})` : sql``}
     order by (lower(bb.period) < date_trunc('day', now())), abs(extract(epoch from lower(bb.period) - now())) limit 60`);
  return rows.map((r): BalanceRow => ({ bookingId: String(r.booking_id), reference: String(r.reference), status: String(r.status), name: str(r.contact_name),
    phone: str(r.contact_phone), start: iso(r.starts_at), resource: String(r.code),
    priceMinor: minor(r.price_total_minor), paidMinor: minor(r.paid_minor), balanceMinor: minor(r.balance_minor), paymentStatus: String(r.payment_status) }));
}

/** One booking's balance and its payments (for the receipt / collect panel). */
export async function bookingBalance(actor: StaffActor, reference: string) {
  const [r] = await run(actor, sql`
    select bb.*, f.code, f.name_en, f.name_ar, lower(bb.period) as starts_at from app.booking_balances bb join app.facility_resources f on f.id = bb.resource_id
     where bb.organization_id = ${org(actor)} and bb.reference = ${reference.toUpperCase()}`);
  if (!r) return null;
  return { bookingId: String(r.booking_id), reference: String(r.reference), status: String(r.status), name: str(r.contact_name), phone: str(r.contact_phone),
    start: iso(r.starts_at), resource: String(r.code), resourceEn: String(r.name_en), resourceAr: String(r.name_ar), priceMinor: minor(r.price_total_minor),
    paidMinor: minor(r.paid_minor), balanceMinor: minor(r.balance_minor), paymentStatus: String(r.payment_status) };
}
