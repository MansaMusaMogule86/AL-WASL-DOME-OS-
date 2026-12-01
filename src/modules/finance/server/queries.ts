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
  payerKind: "booking" | "academy" | "sale"; saleNumber: string | null; payerName: string | null; bookingId: string | null; bookingReference: string | null; academyId: string | null;
  customerId: string | null; phone: string | null;
}

const paymentSelect = sql`
  select p.*, pr.full_name as staff_name, b.reference as booking_reference, b.contact_name, b.contact_phone, ac.name_en as academy_name,
         cu.full_name as customer_name, ps.number as sale_number
    from app.payments p left join app.pos_sales ps on ps.id = p.sale_id
    left join app.bookings b on b.id = p.booking_id left join app.academies ac on ac.id = p.academy_id
    left join app.customers cu on cu.id = p.customer_id left join app.profiles pr on pr.id = p.created_by`;
const toPayment = (p: Row): PaymentRow => ({
  id: String(p.id), receiptNumber: String(p.receipt_number), method: String(p.method), amountMinor: minor(p.amount_minor), currency: String(p.currency),
  receivedOn: String(day(p.received_on)), reference: str(p.reference), notes: str(p.notes), status: String(p.status), reversedReason: str(p.reversed_reason),
  reversedAt: p.reversed_at ? iso(p.reversed_at) : null, createdAt: iso(p.created_at), staffName: str(p.staff_name),
  payerKind: p.booking_id ? "booking" : p.sale_id ? "sale" : "academy", saleNumber: str(p.sale_number), payerName: str(p.customer_name) ?? str(p.contact_name) ?? str(p.academy_name),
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

export interface ProductRow {
  id: string; kind: "addon" | "good"; sku: string | null; nameEn: string; nameAr: string | null; category: string | null; priceMinor: string;
  trackStock: boolean; reorderLevel: number | null; active: boolean; onHand: number; sold30: number; units30: number; revenue30Minor: string; lastCostMinor: string | null;
}

/** Products with stock on hand and 30-day sales (units and value, completed sales only). */
export async function listProducts(actor: StaffActor, kind?: "addon" | "good") {
  const rows = await run(actor, sql`
    select p.*, coalesce(s.on_hand, 0) as on_hand, coalesce(s.sold_30, 0) as sold_30,
           coalesce(x.units, 0) as units_30, coalesce(x.revenue, 0) as revenue_30,
           (select m.unit_cost_minor from app.stock_movements m where m.product_id = p.id and m.reason = 'purchase' and m.unit_cost_minor is not null
             order by m.created_at desc limit 1) as last_cost
      from app.products p left join app.product_stock s on s.product_id = p.id
      left join (select l.product_id, sum(l.quantity) units, sum(l.total_minor) revenue from app.pos_sale_lines l join app.pos_sales ps on ps.id = l.sale_id
                  where ps.status = 'completed' and ps.created_at > now() - interval '30 days' group by l.product_id) x on x.product_id = p.id
     where p.organization_id = ${org(actor)} ${kind ? sql`and p.kind = ${kind}` : sql``}
     order by p.active desc, p.kind, lower(p.name_en)`);
  return rows.map((r): ProductRow => ({ id: String(r.id), kind: r.kind as ProductRow["kind"], sku: str(r.sku), nameEn: String(r.name_en), nameAr: str(r.name_ar),
    category: str(r.category), priceMinor: minor(r.price_minor), trackStock: Boolean(r.track_stock), reorderLevel: r.reorder_level == null ? null : Number(r.reorder_level),
    active: Boolean(r.active), onHand: Number(r.on_hand), sold30: Number(r.sold_30), units30: Number(r.units_30), revenue30Minor: minor(r.revenue_30),
    lastCostMinor: str(r.last_cost) }));
}

export async function stockMovements(actor: StaffActor, limit = 60) {
  const rows = await run(actor, sql`
    select m.*, p.name_en, p.name_ar, s.number as sale_number, pr.full_name as staff_name from app.stock_movements m join app.products p on p.id = m.product_id
      left join app.pos_sales s on s.id = m.sale_id left join app.profiles pr on pr.id = m.created_by
     where m.organization_id = ${org(actor)} order by m.created_at desc limit ${limit}`);
  return rows.map((r) => ({ id: String(r.id), productEn: String(r.name_en), productAr: str(r.name_ar), quantity: Number(r.quantity), reason: String(r.reason),
    unitCostMinor: str(r.unit_cost_minor), saleNumber: str(r.sale_number), note: str(r.note), at: iso(r.created_at), staffName: str(r.staff_name) }));
}

export interface SaleRow {
  id: string; number: string; totalMinor: string; vatMinor: string; status: string; voidReason: string | null; at: string; staffName: string | null;
  bookingReference: string | null; items: string; method: string | null; paymentId: string | null; receiptNumber: string | null;
}
export async function listSales(actor: StaffActor, f: { today?: boolean; bookingOnly?: boolean } = {}) {
  const rows = await run(actor, sql`
    select s.*, b.reference as booking_reference, pr.full_name as staff_name, p.id as payment_id, p.method, p.receipt_number,
           (select string_agg(l.quantity || '× ' || l.description, ', ' order by l.description) from app.pos_sale_lines l where l.sale_id = s.id) as items
      from app.pos_sales s left join app.bookings b on b.id = s.booking_id left join app.profiles pr on pr.id = s.created_by
      left join app.payments p on p.sale_id = s.id
     where s.organization_id = ${org(actor)}
       ${f.today ? sql`and (s.created_at at time zone 'Asia/Dubai')::date = (now() at time zone 'Asia/Dubai')::date` : sql``}
       ${f.bookingOnly ? sql`and s.booking_id is not null` : sql``}
     order by s.created_at desc limit 100`);
  return rows.map((r): SaleRow => ({ id: String(r.id), number: String(r.number), totalMinor: minor(r.total_minor), vatMinor: minor(r.vat_minor),
    status: String(r.status), voidReason: str(r.void_reason), at: iso(r.created_at), staffName: str(r.staff_name), bookingReference: str(r.booking_reference),
    items: String(r.items ?? ""), method: str(r.method), paymentId: str(r.payment_id), receiptNumber: str(r.receipt_number) }));
}

export async function salesToday(actor: StaffActor) {
  const [r] = await run(actor, sql`
    select count(*) filter (where status = 'completed')::int as n, coalesce(sum(total_minor) filter (where status = 'completed'), 0)::bigint as total
      from app.pos_sales where organization_id = ${org(actor)} and (created_at at time zone 'Asia/Dubai')::date = (now() at time zone 'Asia/Dubai')::date`);
  return { count: Number(r?.n ?? 0), totalMinor: minor(r?.total) };
}

export const EXPENSE_CATEGORIES = ["utilities", "maintenance", "staff", "rent", "marketing", "supplies", "equipment", "cleaning", "professional_fees",
  "bank_fees", "stock_purchase", "other"] as const;

export async function listExpenses(actor: StaffActor, month?: string) {
  const rows = await run(actor, sql`
    select e.*, p.full_name as staff_name from app.expenses e left join app.profiles p on p.id = e.created_by
     where e.organization_id = ${org(actor)} ${month ? sql`and to_char(e.expense_date, 'YYYY-MM') = ${month}` : sql``}
     order by e.expense_date desc, e.created_at desc limit 300`);
  return rows.map((r) => ({ id: String(r.id), number: String(r.number), date: String(day(r.expense_date)), category: String(r.category),
    supplier: String(r.supplier), supplierTrn: str(r.supplier_trn), description: str(r.description), supplierInvoice: str(r.supplier_invoice),
    totalMinor: minor(r.total_minor), vatMinor: minor(r.vat_minor), netMinor: minor(r.net_minor), method: String(r.method), fromDrawer: Boolean(r.paid_from_drawer),
    status: String(r.status), voidReason: str(r.void_reason), staffName: str(r.staff_name) }));
}

export interface CashSession {
  id: string; register: string; openedAt: string; openedBy: string | null; floatMinor: string; closedAt: string | null; closedBy: string | null;
  closedById: string | null; countedMinor: string | null; expectedMinor: string | null; varianceMinor: string | null; closeNote: string | null;
  status: string; approvedBy: string | null; approvalNote: string | null;
}
export async function listCashSessions(actor: StaffActor) {
  const rows = await run(actor, sql`
    select s.*, o.full_name as opened_name, c.full_name as closed_name, a.full_name as approved_name from app.cash_sessions s
      left join app.profiles o on o.id = s.opened_by left join app.profiles c on c.id = s.closed_by left join app.profiles a on a.id = s.approved_by
     where s.organization_id = ${org(actor)} order by (s.status = 'open') desc, (s.status = 'pending_approval') desc, s.opened_at desc limit 30`);
  return rows.map((r): CashSession => ({ id: String(r.id), register: String(r.register), openedAt: iso(r.opened_at), openedBy: str(r.opened_name),
    floatMinor: minor(r.float_minor), closedAt: r.closed_at ? iso(r.closed_at) : null, closedBy: str(r.closed_name), closedById: str(r.closed_by),
    countedMinor: str(r.counted_minor), expectedMinor: str(r.expected_minor), varianceMinor: str(r.variance_minor), closeNote: str(r.close_note),
    status: String(r.status), approvedBy: str(r.approved_name), approvalNote: str(r.approval_note) }));
}

export async function sessionExpected(actor: StaffActor, id: string) {
  const [r] = await run(actor, sql`select * from app.cash_session_expected(${id}::uuid)`);
  return r ? { receiptsMinor: minor(r.receipts), refundsMinor: minor(r.refunds), expensesMinor: minor(r.expenses), expectedMinor: minor(r.expected) } : null;
}

/** Day by day (Dubai): money in by method and source, refunds out, drawer expenses — the last N days. */
export async function dailyReconciliation(actor: StaffActor, days = 14) {
  const rows = await run(actor, sql`
    with d as (select generate_series((now() at time zone 'Asia/Dubai')::date - ${days - 1}::int, (now() at time zone 'Asia/Dubai')::date, interval '1 day')::date as day),
    p as (select received_on as day, method, case when booking_id is not null then 'booking' when sale_id is not null then 'sale' else 'academy' end as src, amount_minor
            from app.payments where organization_id = ${org(actor)} and status = 'recorded'),
    r as (select (decided_at at time zone 'Asia/Dubai')::date as day, method, amount_minor from app.refunds where organization_id = ${org(actor)} and status = 'completed'),
    e as (select expense_date as day, total_minor from app.expenses where organization_id = ${org(actor)} and status = 'recorded' and paid_from_drawer)
    select d.day,
           coalesce((select sum(amount_minor) from p where p.day = d.day and method = 'cash'), 0)::bigint as cash,
           coalesce((select sum(amount_minor) from p where p.day = d.day and method = 'card_terminal'), 0)::bigint as card,
           coalesce((select sum(amount_minor) from p where p.day = d.day and method not in ('cash','card_terminal')), 0)::bigint as other,
           coalesce((select sum(amount_minor) from p where p.day = d.day and src = 'booking'), 0)::bigint as bookings,
           coalesce((select sum(amount_minor) from p where p.day = d.day and src = 'sale'), 0)::bigint as pos,
           coalesce((select sum(amount_minor) from p where p.day = d.day and src = 'academy'), 0)::bigint as academies,
           coalesce((select sum(amount_minor) from r where r.day = d.day), 0)::bigint as refunds,
           coalesce((select sum(amount_minor) from r where r.day = d.day and method = 'cash'), 0)::bigint as cash_refunds,
           coalesce((select sum(total_minor) from e where e.day = d.day), 0)::bigint as drawer_expenses,
           (select count(*) from p where p.day = d.day)::int as receipts
      from d order by d.day desc`);
  return rows.map((r) => ({ day: String(day(r.day)), cashMinor: minor(r.cash), cardMinor: minor(r.card), otherMinor: minor(r.other),
    bookingsMinor: minor(r.bookings), posMinor: minor(r.pos), academiesMinor: minor(r.academies), refundsMinor: minor(r.refunds),
    cashRefundsMinor: minor(r.cash_refunds), drawerExpensesMinor: minor(r.drawer_expenses), receipts: Number(r.receipts) }));
}
