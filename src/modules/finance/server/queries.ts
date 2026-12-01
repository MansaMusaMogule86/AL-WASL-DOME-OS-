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

export interface FinInvoiceRow {
  id: string; number: string | null; kind: "booking" | "academy"; party: string | null; bookingReference: string | null; status: string;
  issueDate: string | null; dueDate: string; totalMinor: string; vatMinor: string; paidMinor: string; creditedMinor: string; outstandingMinor: string;
  academyId: string | null;
}

/** Every invoice (academies and bookings), drafts first, then newest. */
export async function listAllInvoices(actor: StaffActor, f: { status?: string; kind?: string; q?: string } = {}) {
  const rows = await run(actor, sql`
    select s.*, ac.name_en as academy_name, b.reference as booking_reference
      from app.invoice_summary s left join app.academies ac on ac.id = s.academy_id left join app.bookings b on b.id = s.booking_id
     where s.organization_id = ${org(actor)}
       ${f.kind === "booking" ? sql`and s.booking_id is not null` : f.kind === "academy" ? sql`and s.academy_id is not null` : sql``}
       ${f.status === "open" ? sql`and s.status = 'issued' and s.outstanding_minor > 0` : f.status ? sql`and s.display_status = ${f.status}` : sql``}
       ${f.q ? sql`and (coalesce(s.number, '') ilike ${"%" + f.q + "%"} or coalesce(b.reference, '') ilike ${"%" + f.q + "%"}
                   or coalesce(s.bill_to_name, ac.name_en, '') ilike ${"%" + f.q + "%"})` : sql``}
     order by (s.status = 'draft') desc, s.issue_date desc nulls first, s.number desc nulls last, s.created_at desc limit 300`);
  return rows.map((r): FinInvoiceRow => ({
    id: String(r.id), number: str(r.number), kind: r.booking_id ? "booking" : "academy", party: str(r.bill_to_name) ?? str(r.academy_name),
    bookingReference: str(r.booking_reference), status: String(r.display_status), issueDate: day(r.issue_date), dueDate: String(day(r.due_date)),
    totalMinor: minor(r.total_minor), vatMinor: minor(r.vat_minor), paidMinor: minor(r.paid_minor), creditedMinor: minor(r.credited_minor),
    outstandingMinor: minor(r.outstanding_minor), academyId: str(r.academy_id),
  }));
}

export async function invoiceTotals(actor: StaffActor) {
  const [r] = await run(actor, sql`
    select coalesce(sum(total_minor) filter (where status = 'issued' and date_trunc('month', issue_date) = date_trunc('month', (now() at time zone 'Asia/Dubai')::date)), 0)::bigint as month,
           coalesce(sum(vat_minor) filter (where status = 'issued' and date_trunc('month', issue_date) = date_trunc('month', (now() at time zone 'Asia/Dubai')::date)), 0)::bigint as vat_month,
           coalesce(sum(outstanding_minor) filter (where status = 'issued'), 0)::bigint as outstanding,
           coalesce(sum(outstanding_minor) filter (where display_status = 'overdue'), 0)::bigint as overdue,
           count(*) filter (where status = 'draft')::int as drafts
      from app.invoice_summary where organization_id = ${org(actor)}`);
  return { monthMinor: minor(r?.month), vatMonthMinor: minor(r?.vat_month), outstandingMinor: minor(r?.outstanding), overdueMinor: minor(r?.overdue),
    drafts: Number(r?.drafts ?? 0) };
}

/** A booking invoice with lines, applied payments and credit notes (academy invoices have their own page). */
export async function getBookingInvoice(actor: StaffActor, id: string) {
  const [r] = await run(actor, sql`
    select s.*, i.notes, i.bill_to_trn, i.supplier_trn, i.issued_at, b.reference as booking_reference, b.contact_phone, o.legal_name, o.display_name_en,
           o.display_name_ar, o.trn as org_trn
      from app.invoice_summary s join app.invoices i on i.id = s.id join app.bookings b on b.id = s.booking_id join app.organizations o on o.id = s.organization_id
     where s.id = ${id}::uuid and s.organization_id = ${org(actor)}`);
  if (!r) return null;
  const [lines, allocations, credits] = await Promise.all([
    run(actor, sql`select * from app.invoice_lines where invoice_id = ${id}::uuid order by position, created_at`),
    run(actor, sql`select a.amount_minor, p.id as payment_id, p.receipt_number, p.method, p.received_on, p.status from app.payment_allocations a
      join app.payments p on p.id = a.payment_id where a.invoice_id = ${id}::uuid order by p.received_on, a.created_at`),
    run(actor, sql`select * from app.credit_notes where invoice_id = ${id}::uuid order by created_at`),
  ]);
  return {
    id: String(r.id), number: str(r.number), status: String(r.status), displayStatus: String(r.display_status), issueDate: day(r.issue_date),
    dueDate: String(day(r.due_date)), serviceDate: day(r.period_start), billToName: str(r.bill_to_name), billToTrn: str(r.bill_to_trn),
    bookingId: String(r.booking_id), bookingReference: String(r.booking_reference), phone: str(r.contact_phone), notes: str(r.notes),
    supplierName: str(r.legal_name) ?? String(r.display_name_en), supplierNameAr: str(r.display_name_ar), supplierTrn: str(r.supplier_trn) ?? str(r.org_trn),
    subtotalMinor: minor(r.subtotal_minor), vatMinor: minor(r.vat_minor), totalMinor: minor(r.total_minor), paidMinor: minor(r.paid_minor),
    creditedMinor: minor(r.credited_minor), outstandingMinor: minor(r.outstanding_minor),
    lines: lines.map((l) => ({ id: String(l.id), description: String(l.description), quantity: Number(l.quantity), unitPriceMinor: minor(l.unit_price_minor),
      vatRateBp: Number(l.vat_rate_bp), vatInclusive: Boolean(l.vat_inclusive), netMinor: minor(l.net_minor), vatMinor: minor(l.vat_minor), totalMinor: minor(l.total_minor) })),
    allocations: allocations.map((a) => ({ amountMinor: minor(a.amount_minor), paymentId: String(a.payment_id), receiptNumber: String(a.receipt_number),
      method: String(a.method), receivedOn: String(day(a.received_on)), status: String(a.status) })),
    credits: credits.map((c) => ({ id: String(c.id), number: String(c.number), issueDate: String(day(c.issue_date)), reason: String(c.reason), totalMinor: minor(c.total_minor) })),
  };
}

export interface RefundRow {
  id: string; number: string; amountMinor: string; method: string; reason: string; status: string; requestedAt: string; requestedBy: string | null;
  requestedById: string | null; decidedAt: string | null; decidedBy: string | null; decisionNote: string | null; receiptNumber: string; paymentId: string;
  payer: string | null; bookingReference: string | null; creditNote: string | null;
}

export async function listRefunds(actor: StaffActor, status?: string) {
  const rows = await run(actor, sql`
    select r.*, p.receipt_number, b.reference as booking_reference, coalesce(cu.full_name, b.contact_name, ac.name_en) as payer,
           rq.full_name as requested_name, dc.full_name as decided_name, cn.number as credit_note_number
      from app.refunds r join app.payments p on p.id = r.payment_id
      left join app.bookings b on b.id = p.booking_id left join app.customers cu on cu.id = p.customer_id left join app.academies ac on ac.id = p.academy_id
      left join app.profiles rq on rq.id = r.requested_by left join app.profiles dc on dc.id = r.decided_by left join app.credit_notes cn on cn.id = r.credit_note_id
     where r.organization_id = ${org(actor)} ${status ? sql`and r.status = ${status}` : sql``}
     order by (r.status = 'pending_approval') desc, r.requested_at desc limit 200`);
  return rows.map((r): RefundRow => ({ id: String(r.id), number: String(r.number), amountMinor: minor(r.amount_minor), method: String(r.method),
    reason: String(r.reason), status: String(r.status), requestedAt: iso(r.requested_at), requestedBy: str(r.requested_name), requestedById: str(r.requested_by),
    decidedAt: r.decided_at ? iso(r.decided_at) : null, decidedBy: str(r.decided_name), decisionNote: str(r.decision_note), receiptNumber: String(r.receipt_number),
    paymentId: String(r.payment_id), payer: str(r.payer), bookingReference: str(r.booking_reference), creditNote: str(r.credit_note_number) }));
}

export async function refundTotals(actor: StaffActor) {
  const [r] = await run(actor, sql`
    select coalesce(sum(amount_minor) filter (where status = 'completed' and date_trunc('month', decided_at at time zone 'Asia/Dubai') = date_trunc('month', now() at time zone 'Asia/Dubai')), 0)::bigint as month,
           count(*) filter (where status = 'completed' and date_trunc('month', decided_at at time zone 'Asia/Dubai') = date_trunc('month', now() at time zone 'Asia/Dubai'))::int as n_month,
           count(*) filter (where status = 'pending_approval')::int as pending,
           coalesce(sum(amount_minor) filter (where status = 'pending_approval'), 0)::bigint as pending_amount,
           (select refund_approval_minor from app.finance_settings where organization_id = ${org(actor)}) as threshold
      from app.refunds where organization_id = ${org(actor)}`);
  return { monthMinor: minor(r?.month), countMonth: Number(r?.n_month ?? 0), pending: Number(r?.pending ?? 0), pendingMinor: minor(r?.pending_amount),
    thresholdMinor: r?.threshold == null ? "50000" : String(r.threshold) };
}

/** A payment by receipt number with what can still be refunded. */
export async function refundablePayment(actor: StaffActor, receipt: string) {
  const [r] = await run(actor, sql`
    select p.id, p.receipt_number, p.amount_minor, p.method, p.received_on, p.status, b.reference as booking_reference,
           coalesce(cu.full_name, b.contact_name, ac.name_en) as payer,
           p.amount_minor - coalesce((select sum(x.amount_minor) from app.refunds x where x.payment_id = p.id and x.status <> 'rejected'), 0) as left_minor
      from app.payments p left join app.bookings b on b.id = p.booking_id left join app.customers cu on cu.id = p.customer_id
      left join app.academies ac on ac.id = p.academy_id
     where p.organization_id = ${org(actor)} and p.receipt_number = ${receipt.toUpperCase()}`);
  return r ? { id: String(r.id), receiptNumber: String(r.receipt_number), amountMinor: minor(r.amount_minor), method: String(r.method),
    receivedOn: String(day(r.received_on)), status: String(r.status), bookingReference: str(r.booking_reference), payer: str(r.payer), leftMinor: minor(r.left_minor) } : null;
}
