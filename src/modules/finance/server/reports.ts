import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";

/**
 * Finance reports (D-060): read-only aggregates over the documents (no ledger postings yet — Phase 04 ledger ⚖).
 * Every figure is derived from recorded documents; nothing is estimated. Months are Asia/Dubai calendar months.
 */
type Row = Record<string, unknown>;
const run = (actor: StaffActor, q: SQL) => asCurrentUser(actor.claims, async (tx) => (await tx.execute(q)) as unknown as Row[]);
const org = (a: StaffActor) => sql`${a.organization.organizationId}::uuid`;
const m = (v: unknown) => String(v ?? 0);
const range = (month: string) => sql`${`${month}-01`}::date, (${`${month}-01`}::date + interval '1 month')::date`;

/** Revenue dashboard for one month. */
export async function revenueMonth(actor: StaffActor, month: string) {
  const [k] = await run(actor, sql`
    with r(f, t) as (select ${range(month)}),
    pay as (select p.* from app.payments p, r where p.organization_id = ${org(actor)} and p.status = 'recorded' and p.received_on >= r.f and p.received_on < r.t),
    ref as (select x.* from app.refunds x, r where x.organization_id = ${org(actor)} and x.status = 'completed'
              and (x.decided_at at time zone 'Asia/Dubai')::date >= r.f and (x.decided_at at time zone 'Asia/Dubai')::date < r.t),
    bk as (select b.* from app.bookings b, r where b.organization_id = ${org(actor)} and b.status in ('confirmed','checked_in','completed')
              and (lower(b.period) at time zone 'Asia/Dubai')::date >= r.f and (lower(b.period) at time zone 'Asia/Dubai')::date < r.t),
    ex as (select e.* from app.expenses e, r where e.organization_id = ${org(actor)} and e.status = 'recorded' and e.expense_date >= r.f and e.expense_date < r.t)
    select (select coalesce(sum(amount_minor), 0) from pay) as collected,
           (select coalesce(sum(amount_minor), 0) from ref) as refunded,
           (select coalesce(sum(amount_minor), 0) from pay where booking_id is not null) as from_bookings,
           (select coalesce(sum(amount_minor), 0) from pay where sale_id is not null) as from_pos,
           (select coalesce(sum(amount_minor), 0) from pay where academy_id is not null) as from_academies,
           (select coalesce(sum(amount_minor), 0) from pay where method = 'cash') as by_cash,
           (select coalesce(sum(amount_minor), 0) from pay where method = 'card_terminal') as by_card,
           (select coalesce(sum(amount_minor), 0) from pay where method not in ('cash','card_terminal')) as by_other,
           (select coalesce(sum(price_total_minor), 0) from bk) as booked,
           (select count(*) from bk)::int as bookings,
           (select coalesce(sum(total_minor), 0) from ex) as expenses,
           (select coalesce(sum(bb.balance_minor), 0) from app.booking_balances bb where bb.organization_id = ${org(actor)}
               and bb.status in ('confirmed','checked_in','completed') and lower(bb.period) < now()) as unpaid_played,
           (select count(*) from app.booking_balances bb where bb.organization_id = ${org(actor)} and bb.balance_minor > 0
               and bb.status in ('confirmed','checked_in','completed') and lower(bb.period) < now())::int as unpaid_played_n,
           (select coalesce(sum(outstanding_minor), 0) from app.invoice_summary where organization_id = ${org(actor)} and status = 'issued') as invoices_open`);
  const days = await run(actor, sql`
    with r(f, t) as (select ${range(month)})
    select d::date as day,
           coalesce((select sum(amount_minor) from app.payments p where p.organization_id = ${org(actor)} and p.status = 'recorded' and p.received_on = d::date), 0) as collected,
           coalesce((select sum(price_total_minor) from app.bookings b where b.organization_id = ${org(actor)} and b.status in ('confirmed','checked_in','completed')
                      and (lower(b.period) at time zone 'Asia/Dubai')::date = d::date), 0) as booked
      from r, generate_series(r.f, r.t - 1, interval '1 day') d order by d`);
  const facilities = await run(actor, sql`
    with r(f, t) as (select ${range(month)})
    select f.code, f.name_en, f.name_ar, count(b.id)::int as n, coalesce(sum(b.price_total_minor), 0) as value,
           coalesce(sum(extract(epoch from upper(b.period) - lower(b.period)) / 3600), 0)::numeric(10,1)::text as hours
      from app.bookings b join app.facility_resources f on f.id = b.resource_id, r
     where b.organization_id = ${org(actor)} and b.status in ('confirmed','checked_in','completed')
       and (lower(b.period) at time zone 'Asia/Dubai')::date >= r.f and (lower(b.period) at time zone 'Asia/Dubai')::date < r.t
     group by f.id order by value desc limit 12`);
  return {
    collectedMinor: m(k?.collected), refundedMinor: m(k?.refunded), bookingsMinor: m(k?.from_bookings), posMinor: m(k?.from_pos),
    academiesMinor: m(k?.from_academies), cashMinor: m(k?.by_cash), cardMinor: m(k?.by_card), otherMinor: m(k?.by_other),
    bookedMinor: m(k?.booked), bookings: Number(k?.bookings ?? 0), expensesMinor: m(k?.expenses), unpaidPlayedMinor: m(k?.unpaid_played),
    unpaidPlayed: Number(k?.unpaid_played_n ?? 0), invoicesOpenMinor: m(k?.invoices_open),
    days: days.map((d) => ({ day: String(d.day).slice(0, 10), collectedMinor: m(d.collected), bookedMinor: m(d.booked) })),
    facilities: facilities.map((f) => ({ code: String(f.code), nameEn: String(f.name_en), nameAr: String(f.name_ar), count: Number(f.n), valueMinor: m(f.value),
      hours: String(f.hours) })),
  };
}

/** VAT summary for a month: output VAT in documents and collected booking money without an invoice, input VAT on expenses. ⚖ */
export async function vatSummary(actor: StaffActor, month: string) {
  const [v] = await run(actor, sql`
    with r(f, t) as (select ${range(month)}),
    rate as (select case when coalesce((select vat_registered from app.organization_settings where organization_id = ${org(actor)}), false) then 500 else 0 end as bp)
    select (select coalesce(sum(subtotal_minor), 0) from app.invoices i, r where i.organization_id = ${org(actor)} and i.status = 'issued' and i.issue_date >= r.f and i.issue_date < r.t) as inv_net,
           (select coalesce(sum(vat_minor), 0) from app.invoices i, r where i.organization_id = ${org(actor)} and i.status = 'issued' and i.issue_date >= r.f and i.issue_date < r.t) as inv_vat,
           (select coalesce(sum(net_minor), 0) from app.credit_notes c, r where c.organization_id = ${org(actor)} and c.issue_date >= r.f and c.issue_date < r.t) as cn_net,
           (select coalesce(sum(vat_minor), 0) from app.credit_notes c, r where c.organization_id = ${org(actor)} and c.issue_date >= r.f and c.issue_date < r.t) as cn_vat,
           (select coalesce(sum(total_minor - vat_minor), 0) from app.pos_sales s, r where s.organization_id = ${org(actor)} and s.status = 'completed'
               and (s.created_at at time zone 'Asia/Dubai')::date >= r.f and (s.created_at at time zone 'Asia/Dubai')::date < r.t) as pos_net,
           (select coalesce(sum(vat_minor), 0) from app.pos_sales s, r where s.organization_id = ${org(actor)} and s.status = 'completed'
               and (s.created_at at time zone 'Asia/Dubai')::date >= r.f and (s.created_at at time zone 'Asia/Dubai')::date < r.t) as pos_vat,
           (select coalesce(sum(p.amount_minor), 0) from app.payments p, r where p.organization_id = ${org(actor)} and p.status = 'recorded' and p.booking_id is not null
               and p.received_on >= r.f and p.received_on < r.t and not exists (select 1 from app.invoices i where i.booking_id = p.booking_id and i.status = 'issued')) as uninv_gross,
           (select coalesce(sum((p.amount_minor * rate.bp * 2 + (10000 + rate.bp)) / (2 * (10000 + rate.bp))), 0) from app.payments p, r, rate
             where p.organization_id = ${org(actor)} and p.status = 'recorded' and p.booking_id is not null and p.received_on >= r.f and p.received_on < r.t
               and not exists (select 1 from app.invoices i where i.booking_id = p.booking_id and i.status = 'issued')) as uninv_vat,
           (select coalesce(sum(net_minor), 0) from app.expenses e, r where e.organization_id = ${org(actor)} and e.status = 'recorded' and e.expense_date >= r.f and e.expense_date < r.t) as exp_net,
           (select coalesce(sum(vat_minor), 0) from app.expenses e, r where e.organization_id = ${org(actor)} and e.status = 'recorded' and e.expense_date >= r.f and e.expense_date < r.t) as exp_vat,
           (select bp from rate) as rate_bp`);
  const out = BigInt(m(v?.inv_vat)) - BigInt(m(v?.cn_vat)) + BigInt(m(v?.pos_vat)) + BigInt(m(v?.uninv_vat));
  const inp = BigInt(m(v?.exp_vat));
  return {
    rateBp: Number(v?.rate_bp ?? 0),
    lines: [
      { key: "invoices", netMinor: m(v?.inv_net), vatMinor: m(v?.inv_vat) },
      { key: "creditNotes", netMinor: `-${m(v?.cn_net)}`, vatMinor: `-${m(v?.cn_vat)}` },
      { key: "pos", netMinor: m(v?.pos_net), vatMinor: m(v?.pos_vat) },
      { key: "uninvoiced", netMinor: String(BigInt(m(v?.uninv_gross)) - BigInt(m(v?.uninv_vat))), vatMinor: m(v?.uninv_vat) },
    ],
    outputMinor: out.toString(), inputNetMinor: m(v?.exp_net), inputMinor: inp.toString(), netMinor: (out - inp).toString(),
  };
}

/** Management summary (not statutory accounts): money in by source, refunds, expenses by category, result — cash basis. */
export async function managementSummary(actor: StaffActor, month: string) {
  const [s] = await run(actor, sql`
    with r(f, t) as (select ${range(month)})
    select (select coalesce(sum(amount_minor), 0) from app.payments p, r where p.organization_id = ${org(actor)} and p.status = 'recorded' and p.booking_id is not null and p.received_on >= r.f and p.received_on < r.t) as bookings,
           (select coalesce(sum(amount_minor), 0) from app.payments p, r where p.organization_id = ${org(actor)} and p.status = 'recorded' and p.sale_id is not null and p.received_on >= r.f and p.received_on < r.t) as pos,
           (select coalesce(sum(amount_minor), 0) from app.payments p, r where p.organization_id = ${org(actor)} and p.status = 'recorded' and p.academy_id is not null and p.received_on >= r.f and p.received_on < r.t) as academies,
           (select coalesce(sum(amount_minor), 0) from app.refunds x, r where x.organization_id = ${org(actor)} and x.status = 'completed'
               and (x.decided_at at time zone 'Asia/Dubai')::date >= r.f and (x.decided_at at time zone 'Asia/Dubai')::date < r.t) as refunds`);
  const cats = await run(actor, sql`
    with r(f, t) as (select ${range(month)})
    select category, coalesce(sum(total_minor), 0) as total, coalesce(sum(net_minor), 0) as net from app.expenses e, r
     where e.organization_id = ${org(actor)} and e.status = 'recorded' and e.expense_date >= r.f and e.expense_date < r.t group by category order by total desc`);
  const income = BigInt(m(s?.bookings)) + BigInt(m(s?.pos)) + BigInt(m(s?.academies)) - BigInt(m(s?.refunds));
  const spent = cats.reduce((a, c) => a + BigInt(m(c.total)), 0n);
  return { bookingsMinor: m(s?.bookings), posMinor: m(s?.pos), academiesMinor: m(s?.academies), refundsMinor: m(s?.refunds), incomeMinor: income.toString(),
    expenses: cats.map((c) => ({ category: String(c.category), totalMinor: m(c.total), netMinor: m(c.net) })), expensesMinor: spent.toString(),
    resultMinor: (income - spent).toString() };
}

/** Who owes what, by age (invoices by due date; played bookings without an invoice by play date). */
export async function agedReceivables(actor: StaffActor) {
  const rows = await run(actor, sql`
    with today as (select (now() at time zone 'Asia/Dubai')::date as d),
    inv as (select coalesce(s.bill_to_name, ac.name_en) as party, s.number as ref, s.outstanding_minor as amount, today.d - s.due_date as age, 'invoice' as kind
              from app.invoice_summary s left join app.academies ac on ac.id = s.academy_id, today
             where s.organization_id = ${org(actor)} and s.status = 'issued' and s.outstanding_minor > 0),
    bk as (select coalesce(bb.contact_name, '—') as party, bb.reference as ref, bb.balance_minor as amount,
                  today.d - (lower(bb.period) at time zone 'Asia/Dubai')::date as age, 'booking' as kind
             from app.booking_balances bb, today
            where bb.organization_id = ${org(actor)} and bb.balance_minor > 0 and bb.status in ('confirmed','checked_in','completed') and lower(bb.period) < now()
              and not exists (select 1 from app.invoices i where i.booking_id = bb.booking_id and i.status = 'issued'))
    select * from inv union all select * from bk order by age desc, amount desc limit 300`);
  return rows.map((r) => ({ party: String(r.party), ref: String(r.ref), amountMinor: m(r.amount), age: Number(r.age), kind: String(r.kind) }));
}

/** Raw rows for CSV exports. */
export async function exportRows(actor: StaffActor, report: "payments" | "expenses" | "invoices" | "refunds", month: string): Promise<Row[]> {
  const o = org(actor);
  if (report === "payments") return run(actor, sql`
    select p.receipt_number, p.received_on, p.method, p.amount_minor, p.currency, p.status, b.reference as booking, s.number as sale, ac.name_en as academy, p.reference
      from app.payments p left join app.bookings b on b.id = p.booking_id left join app.pos_sales s on s.id = p.sale_id left join app.academies ac on ac.id = p.academy_id
     where p.organization_id = ${o} and to_char(p.received_on, 'YYYY-MM') = ${month} order by p.receipt_number`);
  if (report === "expenses") return run(actor, sql`
    select number, expense_date, category, supplier, supplier_trn, supplier_invoice, net_minor, vat_minor, total_minor, currency, method, paid_from_drawer, status
      from app.expenses where organization_id = ${o} and to_char(expense_date, 'YYYY-MM') = ${month} order by number`);
  if (report === "invoices") return run(actor, sql`
    select number, issue_date, due_date, bill_to_name, subtotal_minor, vat_minor, total_minor, paid_minor, credited_minor, outstanding_minor, currency, display_status
      from app.invoice_summary where organization_id = ${o} and status = 'issued' and to_char(issue_date, 'YYYY-MM') = ${month} order by number`);
  return run(actor, sql`
    select r.number, (r.decided_at at time zone 'Asia/Dubai')::date as completed_on, r.amount_minor, r.currency, r.method, r.status, p.receipt_number, r.reason
      from app.refunds r join app.payments p on p.id = r.payment_id
     where r.organization_id = ${o} and to_char(coalesce(r.decided_at, r.requested_at) at time zone 'Asia/Dubai', 'YYYY-MM') = ${month} order by r.number`);
}
