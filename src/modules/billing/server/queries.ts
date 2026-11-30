import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";

/** Academy billing read models (D-055). RLS: invoices.read (+ academies.read for names). Amounts are fils strings. */
type Row = Record<string, unknown>;
const run = (actor: StaffActor, q: SQL) => asCurrentUser(actor.claims, async (tx) => (await tx.execute(q)) as unknown as Row[]);
const org = (a: StaffActor) => sql`${a.organization.organizationId}::uuid`;
const str = (v: unknown) => (v == null ? null : String(v));
const day = (v: unknown) => (v == null ? null : String(v).slice(0, 10));
const minor = (v: unknown) => (v == null ? "0" : String(v));

export type InvoiceStatus = "draft" | "issued" | "partially_paid" | "paid" | "overdue" | "credited";

export interface InvoiceRow {
  id: string; number: string | null; academyId: string; academyEn: string; academyAr: string | null;
  status: InvoiceStatus; issueDate: string | null; dueDate: string; periodStart: string | null; periodEnd: string | null;
  currency: string; totalMinor: string; paidMinor: string; creditedMinor: string; outstandingMinor: string; isDemo: boolean;
}

const mapInvoice = (r: Row): InvoiceRow => ({
  id: String(r.id), number: str(r.number), academyId: String(r.academy_id), academyEn: String(r.name_en), academyAr: str(r.name_ar),
  status: String(r.display_status) as InvoiceStatus, issueDate: day(r.issue_date), dueDate: String(day(r.due_date)),
  periodStart: day(r.period_start), periodEnd: day(r.period_end), currency: String(r.currency), totalMinor: minor(r.total_minor),
  paidMinor: minor(r.paid_minor), creditedMinor: minor(r.credited_minor), outstandingMinor: minor(r.outstanding_minor), isDemo: Boolean(r.is_demo),
});

export async function listInvoices(actor: StaffActor, f: { status?: string; academyId?: string } = {}) {
  const rows = await run(actor, sql`
    select s.*, ac.name_en, ac.name_ar from app.invoice_summary s join app.academies ac on ac.id = s.academy_id
     where s.organization_id = ${org(actor)}
       ${f.academyId ? sql`and s.academy_id = ${f.academyId}::uuid` : sql``}
       ${f.status === "open" ? sql`and s.status = 'issued' and s.outstanding_minor > 0` : f.status ? sql`and s.display_status = ${f.status}` : sql``}
     order by (s.status = 'draft') desc, s.issue_date desc nulls first, s.number desc nulls last, s.created_at desc
     limit 300`);
  return rows.map(mapInvoice);
}

export async function billingTotals(actor: StaffActor) {
  const [r] = await run(actor, sql`
    select coalesce(sum(total_minor) filter (where status = 'issued'), 0)::bigint::text as invoiced,
           coalesce(sum(paid_minor) filter (where status = 'issued'), 0)::bigint::text as collected,
           coalesce(sum(outstanding_minor) filter (where status = 'issued'), 0)::bigint::text as outstanding,
           coalesce(sum(outstanding_minor) filter (where display_status = 'overdue'), 0)::bigint::text as overdue,
           count(*) filter (where display_status = 'overdue')::int as overdue_count,
           count(*) filter (where status = 'draft')::int as drafts
      from app.invoice_summary where organization_id = ${org(actor)}`);
  return { invoiced: minor(r?.invoiced), collected: minor(r?.collected), outstanding: minor(r?.outstanding), overdue: minor(r?.overdue),
    overdueCount: Number(r?.overdue_count ?? 0), drafts: Number(r?.drafts ?? 0) };
}

export async function getInvoice(actor: StaffActor, id: string) {
  const [r] = await run(actor, sql`
    select s.*, i.notes, i.bill_to_name, i.supplier_trn, i.issued_at, i.contract_id, ac.name_en, ac.name_ar,
           k.reference as contract_reference, k.title as contract_title, o.legal_name, o.display_name_en, o.display_name_ar, o.trn as org_trn
      from app.invoice_summary s join app.invoices i on i.id = s.id join app.academies ac on ac.id = s.academy_id
      join app.organizations o on o.id = s.organization_id
      left join app.academy_contracts k on k.id = i.contract_id
     where s.id = ${id}::uuid and s.organization_id = ${org(actor)}`);
  if (!r) return null;
  const lines = await run(actor, sql`select * from app.invoice_lines where invoice_id = ${id}::uuid order by position, created_at`);
  const allocations = await run(actor, sql`
    select a.id, a.amount_minor, a.created_at, p.id as payment_id, p.receipt_number, p.method, p.received_on, p.reference, p.status
      from app.payment_allocations a join app.payments p on p.id = a.payment_id where a.invoice_id = ${id}::uuid order by p.received_on, a.created_at`);
  const credits = await run(actor, sql`select * from app.credit_notes where invoice_id = ${id}::uuid order by created_at`);
  const unallocated = await run(actor, sql`
    select p.id, p.receipt_number, p.received_on, p.method, (p.amount_minor - coalesce(sum(a.amount_minor), 0))::bigint::text as left_minor
      from app.payments p left join app.payment_allocations a on a.payment_id = p.id
     where p.academy_id = ${String(r.academy_id)}::uuid and p.status = 'recorded'
     group by p.id having p.amount_minor - coalesce(sum(a.amount_minor), 0) > 0 order by p.received_on`);
  return {
    ...mapInvoice(r),
    subtotalMinor: minor(r.subtotal_minor), vatMinor: minor(r.vat_minor), notes: str(r.notes), billToName: str(r.bill_to_name),
    supplierTrn: str(r.supplier_trn) ?? str(r.org_trn), supplierName: str(r.legal_name) ?? String(r.display_name_en),
    supplierNameAr: str(r.display_name_ar), contractReference: str(r.contract_reference), contractTitle: str(r.contract_title),
    lines: lines.map((l) => ({ id: String(l.id), description: String(l.description), quantity: Number(l.quantity),
      unitPriceMinor: minor(l.unit_price_minor), vatRateBp: Number(l.vat_rate_bp), netMinor: minor(l.net_minor),
      vatMinor: minor(l.vat_minor), totalMinor: minor(l.total_minor) })),
    allocations: allocations.map((a) => ({ id: String(a.id), amountMinor: minor(a.amount_minor), paymentId: String(a.payment_id),
      receiptNumber: String(a.receipt_number), method: String(a.method), receivedOn: String(day(a.received_on)), reference: str(a.reference),
      status: String(a.status) })),
    credits: credits.map((c) => ({ id: String(c.id), number: String(c.number), issueDate: String(day(c.issue_date)), reason: String(c.reason),
      totalMinor: minor(c.total_minor), vatMinor: minor(c.vat_minor) })),
    unallocatedPayments: unallocated.map((p) => ({ id: String(p.id), receiptNumber: String(p.receipt_number), receivedOn: String(day(p.received_on)),
      method: String(p.method), leftMinor: minor(p.left_minor) })),
  };
}
export type InvoiceDetail = NonNullable<Awaited<ReturnType<typeof getInvoice>>>;

export async function listPayments(actor: StaffActor, academyId?: string) {
  const rows = await run(actor, sql`
    select p.*, ac.name_en, ac.name_ar, (p.amount_minor - coalesce((select sum(a.amount_minor) from app.payment_allocations a where a.payment_id = p.id), 0))::bigint::text as left_minor,
           (select string_agg(i.number, ', ' order by i.number) from app.payment_allocations a join app.invoices i on i.id = a.invoice_id where a.payment_id = p.id) as invoices
      from app.payments p join app.academies ac on ac.id = p.academy_id
     where p.organization_id = ${org(actor)} ${academyId ? sql`and p.academy_id = ${academyId}::uuid` : sql``}
     order by p.received_on desc, p.created_at desc limit 200`);
  return rows.map((p) => ({ id: String(p.id), receiptNumber: String(p.receipt_number), academyId: String(p.academy_id), academyEn: String(p.name_en),
    academyAr: str(p.name_ar), method: String(p.method), amountMinor: minor(p.amount_minor), leftMinor: minor(p.left_minor), currency: String(p.currency),
    receivedOn: String(day(p.received_on)), reference: str(p.reference), status: String(p.status), reversedReason: str(p.reversed_reason),
    invoices: str(p.invoices) }));
}

export async function listBalances(actor: StaffActor) {
  const rows = await run(actor, sql`
    select * from app.academy_balances where organization_id = ${org(actor)} and (invoiced_minor > 0 or received_minor > 0)
     order by outstanding_minor desc, lower(name_en)`);
  return rows.map((b) => ({ academyId: String(b.academy_id), nameEn: String(b.name_en), nameAr: str(b.name_ar),
    invoicedMinor: minor(b.invoiced_minor), creditedMinor: minor(b.credited_minor), paidMinor: minor(b.paid_minor),
    outstandingMinor: minor(b.outstanding_minor), currentMinor: minor(b.current_minor), d30: minor(b.overdue_1_30_minor),
    d60: minor(b.overdue_31_60_minor), d90: minor(b.overdue_61_90_minor), d90plus: minor(b.overdue_90_plus_minor),
    openInvoices: Number(b.open_invoices), oldestDue: day(b.oldest_due), unallocatedMinor: minor(b.unallocated_minor) }));
}

/** Academies + their contracts for the "new invoice" form. */
export async function billingTargets(actor: StaffActor) {
  const academies = await run(actor, sql`select id, name_en, name_ar from app.academies where organization_id = ${org(actor)} order by lower(name_en)`);
  const contracts = await run(actor, sql`select id, academy_id, reference, title, billing_basis, rate_minor, status from app.academy_contracts
    where organization_id = ${org(actor)} and status in ('active','suspended','ended') order by reference desc`);
  return {
    academies: academies.map((a) => ({ id: String(a.id), nameEn: String(a.name_en), nameAr: str(a.name_ar) })),
    contracts: contracts.map((k) => ({ id: String(k.id), academyId: String(k.academy_id), reference: String(k.reference), title: String(k.title),
      basis: String(k.billing_basis), rateMinor: str(k.rate_minor) })),
  };
}
