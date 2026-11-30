/**
 * D-055 (migration 2100): academy invoices, payments, allocations, credit notes and balances.
 * Money is bigint fils; issued documents are immutable; numbering is gap-free per type and year.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withRls } from "@/db/rls";
import * as schema from "@/db/schema";
import { admin, expectSqlState, orgWithRoles, sqlAs } from "./helpers";

const raceClient = postgres(inject("appUrl"), { max: 12, prepare: false, max_pipeline: 1, onnotice: () => {} });
const raceDb = drizzle(raceClient, { schema });
afterAll(() => raceClient.end());

type Org = Awaited<ReturnType<typeof orgWithRoles>>;
let O: Org;
let owner: string, acct: string, recep: string, ops: string, academy: string;
const q = <T extends Record<string, unknown> = Record<string, unknown>>(user: string, query: ReturnType<typeof sql>) => sqlAs<T>(user, "aal2", query);
const one = async <T,>(p: Promise<Record<string, unknown>[]>, k = "v") => (await p)[0]![k] as T;
const today = () => new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10);
const summary = async (id: string) => (await admin`select * from app.invoice_summary where id = ${id}`)[0]!;

async function draft(lines: Array<[string, number, number]>) {
  const id = await one<string>(q(acct, sql`select app.create_academy_invoice(${academy}::uuid, null, ${today()}::date, null, null, 'DEMO') as v`));
  for (const [d, qty, unit] of lines) await q(acct, sql`select app.add_invoice_line(${id}::uuid, ${d}, ${qty}, ${unit}::bigint)`);
  return id;
}

beforeAll(async () => {
  O = await orgWithRoles(["accountant", "receptionist", "operations"], "bill");
  owner = O.owner.id; acct = O.members.accountant!.id; recep = O.members.receptionist!.id; ops = O.members.operations!.id;
  await admin`insert into app.organization_settings (organization_id, vat_registered) values (${O.orgId}, true)
              on conflict (organization_id) do update set vat_registered = true`;
  academy = (await admin`insert into app.academies (organization_id, name_en, category, created_by)
                         values (${O.orgId}, 'DEMO Billing Academy', 'football_academy', ${owner}) returning id`)[0]!.id as string;
});

describe("invoices", () => {
  it("computes lines with 5% VAT half-up, issues with a sequential number and freezes the document", async () => {
    const id = await draft([["DEMO pitch hour", 3, 33333], ["DEMO bibs", 1, 10]]);
    const [inv] = await admin`select subtotal_minor, vat_minor, total_minor, status, number from app.invoices where id = ${id}`;
    // 3 × 333.33 = 999.99 → VAT 50.00 (49.9995 half-up); 0.10 → VAT 0.01 (0.005 half-up)
    expect(inv).toMatchObject({ subtotal_minor: "100009", vat_minor: "5001", total_minor: "105010", status: "draft", number: null });
    const number = await one<string>(q(acct, sql`select app.issue_invoice(${id}::uuid) as v`));
    expect(number).toMatch(new RegExp(`^INV-${today().slice(0, 4)}-\\d{5}$`));
    await expectSqlState(q(acct, sql`select app.add_invoice_line(${id}::uuid, 'late', 1, 100::bigint)`), "AW070");
    await expectSqlState(admin`update app.invoices set notes = 'tamper' where id = ${id}`, "AW070");
    await expectSqlState(admin`delete from app.invoices where id = ${id}`, "AW070");
    await expectSqlState(q(acct, sql`select app.issue_invoice(${id}::uuid)`), "AW020");
  });

  it("refuses to issue an empty invoice; a draft can be discarded", async () => {
    const id = await draft([]);
    await expectSqlState(q(acct, sql`select app.issue_invoice(${id}::uuid)`), "AW071");
    await q(acct, sql`select app.discard_invoice_draft(${id}::uuid)`);
    expect(await admin`select 1 from app.invoices where id = ${id}`).toHaveLength(0);
  });

  it("numbers stay unique and gap-free when many invoices are issued at once", async () => {
    const ids = await Promise.all(Array.from({ length: 8 }, () => draft([["DEMO hour", 1, 1000]])));
    const results = await Promise.allSettled(ids.map((id) =>
      withRls(raceDb, { claims: { sub: acct, aal: "aal2" }, requestId: randomUUID() }, (tx) => tx.execute(sql`select app.issue_invoice(${id}::uuid) as v`))));
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    const nums = (await admin`select number from app.invoices where id = any(${ids}) order by number`).map((r) => Number(String(r.number).slice(-5)));
    expect(new Set(nums).size).toBe(8);
    expect(nums[7]! - nums[0]!).toBe(7); // consecutive
  });

  it("only finance roles see invoices; reception records payments but cannot issue", async () => {
    const id = await draft([["DEMO hour", 1, 1000]]);
    expect(await q(ops, sql`select id from app.invoices where id = ${id}::uuid`)).toHaveLength(0);
    await expectSqlState(q(recep, sql`select app.issue_invoice(${id}::uuid)`), "42501");
    await expectSqlState(q(ops, sql`select app.record_payment(${academy}::uuid, 'cash', 100::bigint, ${today()}::date, null, null)`), "42501");
    expect(await q(recep, sql`select id from app.invoices where id = ${id}::uuid`)).toHaveLength(1);
  });
});

describe("payments, credit notes and balances", () => {
  it("allocates up to the outstanding amount, keeps the rest unallocated, reverses cleanly", async () => {
    const id = await draft([["DEMO month", 1, 100000]]);        // 1 000.00 + VAT 50.00 = 1 050.00
    await q(acct, sql`select app.issue_invoice(${id}::uuid)`);
    const p1 = await one<string>(q(recep, sql`select app.record_payment(${academy}::uuid, 'bank_transfer', 60000::bigint, ${today()}::date, 'DEMO TT-1', null, ${id}::uuid) as v`));
    expect(await summary(id)).toMatchObject({ paid_minor: "60000", outstanding_minor: "45000", display_status: "partially_paid" });
    const p2 = await one<string>(q(recep, sql`select app.record_payment(${academy}::uuid, 'cash', 50000::bigint, ${today()}::date, null, null, ${id}::uuid) as v`));
    expect(await summary(id)).toMatchObject({ paid_minor: "105000", outstanding_minor: "0", display_status: "paid" });
    const [p2row] = await admin`select receipt_number from app.payments where id = ${p2}`;
    expect(String(p2row!.receipt_number)).toMatch(/^RCT-\d{4}-\d{5}$/);
    await expectSqlState(q(recep, sql`select app.allocate_payment(${p2}::uuid, ${id}::uuid, null)`), "AW073"); // nothing left
    // payments are immutable except reversal, which only finance managers may do
    await expectSqlState(admin`update app.payments set amount_minor = 1 where id = ${p1}`, "AW070");
    await expectSqlState(q(recep, sql`select app.reverse_payment(${p1}::uuid, 'DEMO bounced')`), "42501");
    await q(acct, sql`select app.reverse_payment(${p1}::uuid, 'DEMO transfer bounced')`);
    expect(await summary(id)).toMatchObject({ paid_minor: "45000", outstanding_minor: "60000" });
    await expectSqlState(q(recep, sql`select app.record_payment(${academy}::uuid, 'cash', 100::bigint, '2999-01-01'::date, null, null)`), "AW013");
  });

  it("credit notes reduce the outstanding amount, never beyond it, with proportional VAT", async () => {
    const id = await draft([["DEMO month", 1, 100000]]);        // total 105 000
    await q(acct, sql`select app.issue_invoice(${id}::uuid)`);
    await expectSqlState(q(acct, sql`select app.issue_credit_note(${id}::uuid, 105001::bigint, 'DEMO too much')`), "AW073");
    const cn = await one<string>(q(acct, sql`select app.issue_credit_note(${id}::uuid, 21000::bigint, 'DEMO two sessions cancelled') as v`));
    expect(cn).toMatch(/^CN-\d{4}-\d{5}$/);
    const [row] = await admin`select net_minor, vat_minor from app.credit_notes where number = ${cn} and organization_id = ${O.orgId}`;
    expect(row).toMatchObject({ net_minor: "20000", vat_minor: "1000" });
    expect(await summary(id)).toMatchObject({ credited_minor: "21000", outstanding_minor: "84000" });
    await q(acct, sql`select app.issue_credit_note(${id}::uuid, 84000::bigint, 'DEMO contract ended')`);
    expect(await summary(id)).toMatchObject({ outstanding_minor: "0", display_status: "credited" });
    await expectSqlState(admin`delete from app.credit_notes where number = ${cn}`, "AW070");
  });

  it("academy balance shows outstanding and aging; overdue invoices are flagged", async () => {
    const other = (await admin`insert into app.academies (organization_id, name_en, category, created_by)
                               values (${O.orgId}, 'DEMO Aging Academy', 'football_academy', ${owner}) returning id`)[0]!.id as string;
    const id = await one<string>(q(acct, sql`select app.create_academy_invoice(${other}::uuid, null, ${today()}::date, null, null, null) as v`));
    await q(acct, sql`select app.add_invoice_line(${id}::uuid, 'DEMO month', 1, 200000::bigint)`);
    await q(acct, sql`select app.issue_invoice(${id}::uuid)`);
    // age it (test-only: bypass immutability as the table owner would never do in production)
    await admin.begin(async (t) => {
      await t`set local session_replication_role = replica`;
      await t`update app.invoices set due_date = due_date - 45, issue_date = issue_date - 60 where id = ${id}`;
    });
    expect((await summary(id)).display_status).toBe("overdue");
    const [bal] = await q(acct, sql`select * from app.academy_balances where academy_id = ${other}::uuid`);
    expect(bal).toMatchObject({ outstanding_minor: "210000", overdue_31_60_minor: "210000", open_invoices: 1 });
    // the view is RLS-bound: operations staff see no finance figures
    expect(await q(ops, sql`select * from app.academy_balances where academy_id = ${other}::uuid and outstanding_minor > 0`)).toHaveLength(0);
  });
});
