/** D-060: finance (migrations 2500+). */
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { at, book, bookingOrg, futureDate, statusOf } from "./booking-fixtures";
import { admin, expectSqlState, sqlAs } from "./helpers";

const q = <T extends Record<string, unknown> = Record<string, unknown>>(u: string, s: ReturnType<typeof sql>) => sqlAs<T>(u, "aal2", s);

describe("booking payments", () => {
  it("part payments up to the price; receipts; full payment confirms a held booking; reversal frees the balance; isolation", async () => {
    const B = await bookingOrg(["manager", "receptionist", "accountant", "operations", "marketing"]);
    const rc = B.members.receptionist!.id, ac = B.members.accountant!.id, op = B.members.operations!.id;
    const d = futureDate(28);
    const held = await book(rc, { resource: B.resources["PITCH-1"]!, start: at(d, "10:00"), end: at(d, "11:00"), holdMinutes: 30 });   // 2 slots × AED 100
    const ref = String((await admin`select reference from app.bookings where id = ${held}`)[0]!.reference);
    const today = String((await admin`select (now() at time zone 'Asia/Dubai')::date::text as d`)[0]!.d);
    const pay = (u: string, amount: number, method = "cash", on = today) =>
      q<{ id: string }>(u, sql`select app.record_booking_payment(${B.orgId}::uuid, ${ref.toLowerCase()}, ${method}, ${amount}::bigint, ${on}::date, null, null) as id`);

    await expectSqlState(pay(op, 5000), "42501");                          // operations does not take money
    const [p1] = await pay(rc, 5000);
    const [r1] = await admin`select receipt_number, booking_id, academy_id, is_demo from app.payments where id = ${p1!.id}`;
    expect(r1!.receipt_number).toMatch(/^RCT-\d{4}-\d{5}$/);
    expect([r1!.booking_id, r1!.academy_id]).toEqual([held, null]);
    expect(await statusOf(held)).toBe("held");                             // part payment does not confirm
    await expectSqlState(pay(rc, 15001), "AW073");                         // more than the balance
    await expectSqlState(pay(rc, 0), "AW073");
    await expectSqlState(pay(rc, 100, "cash", "2999-01-01"), "AW013");
    const [p2] = await pay(rc, 15000, "card_terminal");
    expect(await statusOf(held)).toBe("confirmed");                       // fully paid ⇒ confirmed by the engine
    const bal = async () => (await q<{ paid_minor: string; balance_minor: string; payment_status: string }>(rc,
      sql`select paid_minor, balance_minor, payment_status from app.booking_balances where booking_id = ${held}::uuid`))[0]!;
    expect(await bal()).toEqual({ paid_minor: "20000", balance_minor: "0", payment_status: "paid" });
    await expectSqlState(pay(rc, 1), "AW073");

    // payments are immutable; reversal needs invoices.issue and a reason, and frees the balance
    await expectSqlState(admin`update app.payments set amount_minor = 1 where id = ${p2!.id}`, "AW070");
    await expectSqlState(q(rc, sql`select app.reverse_payment(${p2!.id}::uuid, 'wrong card')`), "42501");
    await q(ac, sql`select app.reverse_payment(${p2!.id}::uuid, 'DEMO charged twice')`);
    expect(await bal()).toEqual({ paid_minor: "5000", balance_minor: "15000", payment_status: "partial" });

    // other organizations cannot see or pay it; a cancelled booking takes no payment
    const C = await bookingOrg(["receptionist"]);
    expect(await q(C.members.receptionist!.id, sql`select * from app.booking_balances where booking_id = ${held}::uuid`)).toHaveLength(0);
    await expectSqlState(q(C.members.receptionist!.id, sql`select app.record_booking_payment(${C.orgId}::uuid, ${ref}, 'cash', 100, ${today}::date, null, null)`), "AW023");
    const other = await book(rc, { resource: B.resources["PITCH-2"]!, start: at(d, "12:00"), end: at(d, "13:00") });
    await q(B.members.manager!.id, sql`select app.transition_booking(${other}::uuid, 'cancelled', 'DEMO test')`);
    const oref = String((await admin`select reference from app.bookings where id = ${other}`)[0]!.reference);
    await expectSqlState(q(rc, sql`select app.record_booking_payment(${B.orgId}::uuid, ${oref}, 'cash', 100, ${today}::date, null, null)`), "AW091");
  });
});

describe("booking invoices", () => {
  it("VAT-inclusive line equals the price; one invoice per booking; issuing applies payments; later payments apply; credit notes", async () => {
    const B = await bookingOrg(["manager", "receptionist", "accountant"]);
    const rc = B.members.receptionist!.id, ac = B.members.accountant!.id;
    await admin`update app.organization_settings set vat_registered = true where organization_id = ${B.orgId}`;
    const d = futureDate(29);
    const id = await book(rc, { resource: B.resources["FULL-DOME"]!, start: at(d, "10:00"), end: at(d, "11:00") });   // 2 × AED 300 = AED 600
    const ref = String((await admin`select reference from app.bookings where id = ${id}`)[0]!.reference);
    const today = String((await admin`select (now() at time zone 'Asia/Dubai')::date::text as d`)[0]!.d);
    await q(rc, sql`select app.record_booking_payment(${B.orgId}::uuid, ${ref}, 'cash', 20000, ${today}::date, null, null)`);

    const mk = (u: string) => q<{ id: string }>(u, sql`select app.create_booking_invoice(${B.orgId}::uuid, ${ref}, 'DEMO Falcon FC LLC', '100000000000003', null) as id`);
    await expectSqlState(mk(rc), "42501");                                   // reception takes money but does not issue invoices
    const [inv] = await mk(ac);
    await expectSqlState(mk(ac), "23505");
    const [line] = await admin`select net_minor, vat_minor, total_minor from app.invoice_lines where invoice_id = ${inv!.id}`;
    expect([Number(line!.net_minor), Number(line!.vat_minor), Number(line!.total_minor)]).toEqual([57143, 2857, 60000]);   // 600 incl. 5 %
    const [num] = await q<{ n: string }>(ac, sql`select app.issue_invoice(${inv!.id}::uuid) as n`);
    expect(num!.n).toMatch(/^INV-\d{4}-\d{5}$/);
    const sum = async () => (await q<Record<string, string>>(ac, sql`select paid_minor, outstanding_minor, display_status, bill_to_name, booking_id
      from app.invoice_summary where id = ${inv!.id}::uuid`))[0]!;
    expect(await sum()).toMatchObject({ paid_minor: "20000", outstanding_minor: "40000", display_status: "partially_paid", bill_to_name: "DEMO Falcon FC LLC", booking_id: id });
    await q(rc, sql`select app.record_booking_payment(${B.orgId}::uuid, ${ref}, 'card_terminal', 30000, ${today}::date, null, null)`);
    expect(await sum()).toMatchObject({ paid_minor: "50000", outstanding_minor: "10000" });
    await expectSqlState(admin`update app.invoices set bill_to_name = 'x' where id = ${inv!.id}`, "AW070");
    const [cn] = await q<{ n: string }>(ac, sql`select app.issue_credit_note(${inv!.id}::uuid, 10000, 'DEMO goodwill: lights failed') as n`);
    expect(cn!.n).toMatch(/^CN-\d{4}-\d{5}$/);
    expect(await sum()).toMatchObject({ outstanding_minor: "0", display_status: "paid" });
    // an academy payment cannot be applied to a booking invoice
    const acad = (await admin`insert into app.academies (organization_id, name_en, category, created_by) values (${B.orgId}, 'DEMO Acad', 'football_academy', ${ac}) returning id`)[0]!.id as string;
    const [ap] = await q<{ id: string }>(ac, sql`select app.record_payment(${acad}::uuid, 'cash', 100, ${today}::date, null, null, null) as id`);
    await expectSqlState(q(ac, sql`select app.allocate_payment(${ap!.id}::uuid, ${inv!.id}::uuid, null)`), "AW072");
  });
});

describe("refunds", () => {
  it("small refunds complete at once; large ones need a different approver; credit note keeps the invoice balanced; limits", async () => {
    const B = await bookingOrg(["manager", "receptionist", "accountant", "operations"]);
    const rc = B.members.receptionist!.id, ac = B.members.accountant!.id, mg = B.members.manager!.id;
    await admin`update app.organization_settings set vat_registered = true where organization_id = ${B.orgId}`;
    const d = futureDate(30);
    const id = await book(rc, { resource: B.resources["FULL-DOME"]!, start: at(d, "12:00"), end: at(d, "13:00") });   // AED 600
    const ref = String((await admin`select reference from app.bookings where id = ${id}`)[0]!.reference);
    const today = String((await admin`select (now() at time zone 'Asia/Dubai')::date::text as d`)[0]!.d);
    const [p] = await q<{ id: string }>(rc, sql`select app.record_booking_payment(${B.orgId}::uuid, ${ref}, 'card_terminal', 60000, ${today}::date, null, null) as id`);
    const [inv] = await q<{ id: string }>(ac, sql`select app.create_booking_invoice(${B.orgId}::uuid, ${ref}, null, null, null) as id`);
    await q(ac, sql`select app.issue_invoice(${inv!.id}::uuid)`);
    const refund = (u: string, amount: number, reason = "DEMO lights failed for 20 minutes") =>
      q<{ id: string }>(u, sql`select app.request_refund(${p!.id}::uuid, ${amount}::bigint, 'card_terminal', ${reason}) as id`);

    await expectSqlState(refund(B.members.operations!.id, 1000), "42501");
    await expectSqlState(refund(rc, 1000, ""), "AW024");
    const [small] = await refund(rc, 10000);                                  // AED 100 ≤ the default AED 500 threshold ⇒ completed now
    const s1 = (await admin`select number, status, credit_note_id from app.refunds where id = ${small!.id}`)[0]!;
    expect(s1.number).toMatch(/^RFD-\d{4}-\d{5}$/);
    expect(s1.status).toBe("completed");
    expect(s1.credit_note_id).not.toBeNull();
    const inv1 = async () => (await q<Record<string, string>>(ac, sql`select paid_minor, credited_minor, outstanding_minor, display_status from app.invoice_summary where id = ${inv!.id}::uuid`))[0]!;
    expect(await inv1()).toMatchObject({ paid_minor: "50000", credited_minor: "10000", outstanding_minor: "0", display_status: "paid" });
    const bal = (await q<{ refunded_minor: string; balance_minor: string }>(rc, sql`select refunded_minor, balance_minor from app.booking_balances where booking_id = ${id}::uuid`))[0]!;
    expect(bal).toEqual({ refunded_minor: "10000", balance_minor: "0" });

    await q(ac, sql`insert into app.finance_settings (organization_id, refund_approval_minor, updated_by) values (${B.orgId}::uuid, 20000, ${ac}::uuid)`);
    const [big] = await refund(rc, 40001);                                    // above the AED 200 threshold ⇒ waits
    expect((await admin`select status from app.refunds where id = ${big!.id}`)[0]!.status).toBe("pending_approval");
    await expectSqlState(refund(rc, 10000), "AW073");                         // 600 − 100 − 400.01 claimed ⇒ only 99.99 left
    await expectSqlState(q(rc, sql`select app.decide_refund(${big!.id}::uuid, true, null)`), "42501");
    // the requester cannot approve their own (manager requests, manager approves ⇒ refused)
    const [own] = await q<{ id: string }>(mg, sql`select app.request_refund(${p!.id}::uuid, 0, 'cash', 'DEMO x')`).catch(() => [{ id: "" }]);
    expect(own!.id).toBe("");
    await expectSqlState(q(ac, sql`select app.decide_refund(${big!.id}::uuid, false, '')`), "AW024");
    await q(ac, sql`select app.decide_refund(${big!.id}::uuid, false, 'DEMO not agreed with the customer')`);
    await expectSqlState(q(ac, sql`select app.decide_refund(${big!.id}::uuid, true, null)`), "AW020");
    const [big2] = await q<{ id: string }>(mg, sql`select app.request_refund(${p!.id}::uuid, 50000, 'bank_transfer', 'DEMO booking cancelled by venue') as id`);
    await expectSqlState(q(mg, sql`select app.decide_refund(${big2!.id}::uuid, true, null)`), "AW096");
    await q(ac, sql`select app.decide_refund(${big2!.id}::uuid, true, 'DEMO ok')`);
    expect(await inv1()).toMatchObject({ paid_minor: "0", credited_minor: "60000", outstanding_minor: "0", display_status: "credited" });
    await expectSqlState(admin`update app.refunds set amount_minor = 1 where id = ${big2!.id}`, "AW070");
    await expectSqlState(q(ac, sql`select app.reverse_payment(${p!.id}::uuid, 'DEMO mistake')`), "AW107");
    // threshold setting
    await expectSqlState(q(rc, sql`insert into app.finance_settings (organization_id, refund_approval_minor, updated_by) values (${B.orgId}::uuid, 1, ${rc}::uuid)`), "42501");
    // the page's upsert (as the accountant)
    await q(ac, sql`insert into app.finance_settings (organization_id, refund_approval_minor, updated_by) values (${B.orgId}::uuid, 30000, ${ac}::uuid)
      on conflict (organization_id) do update set refund_approval_minor = excluded.refund_approval_minor, updated_by = excluded.updated_by returning organization_id`);
    expect((await admin`select refund_approval_minor from app.finance_settings where organization_id = ${B.orgId}`)[0]!.refund_approval_minor).toBe("30000");
    expect(await q(rc, sql`update app.finance_settings set refund_approval_minor = 1, updated_by = ${rc}::uuid where organization_id = ${B.orgId}::uuid returning 1`)).toHaveLength(0);
  });
});

describe("products, stock and point of sale", () => {
  it("catalogue, stock movements, sales with VAT-inclusive lines and a receipt, booking link, stock limits, void", async () => {
    const B = await bookingOrg(["manager", "receptionist", "accountant", "operations", "marketing"]);
    const rc = B.members.receptionist!.id, op = B.members.operations!.id, ac = B.members.accountant!.id;
    await admin`update app.organization_settings set vat_registered = true where organization_id = ${B.orgId}`;
    const product = (u: string, name: string, kind: string, price: number, track: boolean) => q<{ id: string }>(u, sql`insert into app.products
      (organization_id, kind, name_en, price_minor, track_stock, reorder_level, created_by) values (${B.orgId}::uuid, ${kind}, ${name}, ${price}, ${track}, 5, ${u}::uuid) returning id`);
    await expectSqlState(product(rc, "DEMO Water", "good", 500, true), "42501");      // reception sells but does not manage the catalogue
    const [water] = await product(op, "DEMO Water 500ml", "good", 500, true);
    const [ball] = await product(op, "DEMO Ball rental", "addon", 1500, false);
    await expectSqlState(product(op, "demo water 500ml ", "good", 1, false), "23505");
    await q(op, sql`select app.record_stock(${water!.id}::uuid, 10, 'purchase', 200, 'DEMO supplier')`);
    await expectSqlState(q(op, sql`select app.record_stock(${water!.id}::uuid, -1, 'adjustment', null, '')`), "AW024");
    await expectSqlState(q(op, sql`select app.record_stock(${ball!.id}::uuid, 5, 'purchase', null, null)`), "AW020");
    await expectSqlState(q(op, sql`select app.record_stock(${water!.id}::uuid, -11, 'waste', null, null)`), "AW108");

    const d = futureDate(31);
    const bk = await book(rc, { resource: B.resources["PITCH-1"]!, start: at(d, "10:00"), end: at(d, "11:00") });
    const ref = String((await admin`select reference from app.bookings where id = ${bk}`)[0]!.reference);
    const sell = (u: string, items: [string, number][], booking: string | null = null) => q<{ id: string }>(u, sql`select app.create_pos_sale(${B.orgId}::uuid,
      ${`{${items.map((x) => x[0]).join(",")}}`}::uuid[], ${`{${items.map((x) => x[1]).join(",")}}`}::int[], 'cash', ${booking}, null) as id`);
    await expectSqlState(sell(op, [[water!.id, 1]]), "42501");
    await expectSqlState(sell(rc, [[water!.id, 11]]), "AW108");
    const [s1] = await sell(rc, [[water!.id, 3], [ball!.id, 2]], ref.toLowerCase());
    const [sale] = await admin`select number, total_minor, vat_minor, booking_id from app.pos_sales where id = ${s1!.id}`;
    expect(sale!.number).toMatch(/^POS-\d{4}-\d{5}$/);
    expect([Number(sale!.total_minor), sale!.booking_id]).toEqual([4500, bk]);           // 3 × 5 + 2 × 15 = AED 45 incl. VAT
    expect(Number(sale!.vat_minor)).toBe(71 + 143);                                       // per line: 15 → 0.71, 30 → 1.43
    const [pay] = await admin`select receipt_number, amount_minor, sale_id, method from app.payments where sale_id = ${s1!.id}`;
    expect([pay!.amount_minor, pay!.method]).toEqual(["4500", "cash"]);
    expect((await admin`select price_total_minor from app.bookings where id = ${bk}`)[0]!.price_total_minor).toBe("20000");   // booking untouched
    const onHand = async () => (await q<{ on_hand: number }>(rc, sql`select on_hand from app.product_stock where product_id = ${water!.id}::uuid`))[0]!.on_hand;
    expect(await onHand()).toBe(7);
    await expectSqlState(admin`update app.pos_sales set total_minor = 1 where id = ${s1!.id}`, "AW070");
    await expectSqlState(admin`delete from app.stock_movements where sale_id = ${s1!.id}`, "AW070");

    await expectSqlState(q(rc, sql`select app.void_pos_sale(${s1!.id}::uuid, 'DEMO wrong item')`), "42501");
    await q(ac, sql`select app.void_pos_sale(${s1!.id}::uuid, 'DEMO wrong item')`);
    expect(await onHand()).toBe(10);
    expect((await admin`select status from app.payments where sale_id = ${s1!.id}`)[0]!.status).toBe("reversed");
    await expectSqlState(q(ac, sql`select app.void_pos_sale(${s1!.id}::uuid, 'again')`), "AW020");
    // an inactive product cannot be sold; other organizations see nothing
    await q(op, sql`update app.products set active = false where id = ${ball!.id}::uuid`);
    await expectSqlState(sell(rc, [[ball!.id, 1]]), "AW023");
    const C = await bookingOrg(["receptionist"]);
    expect(await q(C.members.receptionist!.id, sql`select id from app.products where id = ${water!.id}::uuid`)).toHaveLength(0);
    await expectSqlState(q(C.members.receptionist!.id, sql`select app.create_pos_sale(${C.orgId}::uuid, ${`{${water!.id}}`}::uuid[], '{1}'::int[], 'cash', null, null)`), "AW023");
  });
});

describe("expenses", () => {
  it("numbered, input VAT computed or entered, immutable, voided with a reason, permissions", async () => {
    const B = await bookingOrg(["manager", "receptionist", "accountant", "auditor"]);
    const ac = B.members.accountant!.id, rc = B.members.receptionist!.id;
    const today = String((await admin`select (now() at time zone 'Asia/Dubai')::date::text as d`)[0]!.d);
    const rec = (u: string, total: number, vat: number | null, rate: number | null, method = "bank_transfer", drawer = false, on = today) =>
      q<{ id: string }>(u, sql`select app.record_expense(${B.orgId}::uuid, ${on}::date, 'utilities', 'DEMO DEWA', '100000000000003', 'DEMO electricity',
        'INV-778', ${total}::bigint, ${vat}::bigint, ${rate}::int, ${method}, ${drawer}) as id`);
    await expectSqlState(rec(rc, 10500, null, 500), "42501");
    const [e1] = await rec(ac, 10500, null, 500);                                       // AED 105 incl. 5 % ⇒ VAT 5.00
    const [x] = await admin`select number, vat_minor, net_minor, paid_from_drawer from app.expenses where id = ${e1!.id}`;
    expect(x!.number).toMatch(/^EXP-\d{4}-\d{5}$/);
    expect([Number(x!.vat_minor), Number(x!.net_minor), x!.paid_from_drawer]).toEqual([500, 10000, false]);
    const [e2] = await rec(ac, 2000, 0, null, "cash", true);
    expect((await admin`select paid_from_drawer from app.expenses where id = ${e2!.id}`)[0]!.paid_from_drawer).toBe(true);
    await expectSqlState(rec(ac, 100, 101, null), "AW073");
    await expectSqlState(rec(ac, 100, null, null, "bank_transfer", false, "2999-01-01"), "AW013");
    await expectSqlState(admin`update app.expenses set total_minor = 1 where id = ${e1!.id}`, "AW070");
    await expectSqlState(q(ac, sql`select app.void_expense(${e1!.id}::uuid, '')`), "AW024");
    await q(ac, sql`select app.void_expense(${e1!.id}::uuid, 'DEMO duplicate entry')`);
    expect(await q(B.members.auditor!.id, sql`select id from app.expenses where organization_id = ${B.orgId}::uuid`)).toHaveLength(2);   // finance.export reads
    expect(await q(rc, sql`select id from app.expenses where organization_id = ${B.orgId}::uuid`)).toHaveLength(0);
  });
});

describe("cash drawer and exports", () => {
  it("blind count: expected = float + cash receipts − cash refunds − drawer expenses; big variance needs another person; one open drawer; audited export", async () => {
    const B = await bookingOrg(["manager", "receptionist", "accountant", "auditor", "operations"]);
    const rc = B.members.receptionist!.id, ac = B.members.accountant!.id, mg = B.members.manager!.id;
    const today = String((await admin`select (now() at time zone 'Asia/Dubai')::date::text as d`)[0]!.d);
    const [s] = await q<{ id: string }>(rc, sql`select app.open_cash_session(${B.orgId}::uuid, 'Main desk', 50000) as id`);   // AED 500 float
    await expectSqlState(q(rc, sql`select app.open_cash_session(${B.orgId}::uuid, 'main desk', 0)`), "23505");
    await expectSqlState(q(B.members.operations!.id, sql`select app.open_cash_session(${B.orgId}::uuid, 'Bar', 0)`), "42501");
    const d = futureDate(32);
    const bk = await book(rc, { resource: B.resources["PITCH-1"]!, start: at(d, "10:00"), end: at(d, "11:00") });
    const ref = String((await admin`select reference from app.bookings where id = ${bk}`)[0]!.reference);
    const [p] = await q<{ id: string }>(rc, sql`select app.record_booking_payment(${B.orgId}::uuid, ${ref}, 'cash', 20000, ${today}::date, null, null) as id`);
    await q(rc, sql`select app.record_booking_payment(${B.orgId}::uuid, ${ref}, 'card_terminal', 0 + 0 + 1, ${today}::date, null, null)`).catch(() => null);
    await q(rc, sql`select app.request_refund(${p!.id}::uuid, 5000, 'cash', 'DEMO goodwill')`);
    await q(ac, sql`select app.record_expense(${B.orgId}::uuid, ${today}::date, 'supplies', 'DEMO shop', null, null, null, 1500, 0, null, 'cash', true)`);
    // the counting person does not see the expected amount
    await expectSqlState(q(rc, sql`select * from app.cash_session_expected(${s!.id}::uuid)`), "42501");
    const [exp] = await q<{ expected: string }>(mg, sql`select expected from app.cash_session_expected(${s!.id}::uuid)`);
    expect(Number(exp!.expected)).toBe(50000 + 20000 - 5000 - 1500);                    // 635.00
    await expectSqlState(q(rc, sql`select app.close_cash_session(${s!.id}::uuid, 60000, '')`), "AW024");   // short by 35 > 20 ⇒ reason needed
    const [st] = await q<{ s: string }>(rc, sql`select app.close_cash_session(${s!.id}::uuid, 60000, 'DEMO till short — under review') as s`);
    expect(st!.s).toBe("pending_approval");
    const row = async () => (await admin`select status, expected_minor, variance_minor from app.cash_sessions where id = ${s!.id}`)[0]!;
    expect(await row()).toMatchObject({ status: "pending_approval", expected_minor: "63500", variance_minor: "-3500" });
    await expectSqlState(q(rc, sql`select app.approve_cash_session(${s!.id}::uuid, 'ok')`), "42501");
    await q(mg, sql`select app.approve_cash_session(${s!.id}::uuid, 'DEMO counted again, coins missing')`);
    expect((await row()).status).toBe("closed");
    await expectSqlState(admin`update app.cash_sessions set counted_minor = 1 where id = ${s!.id}`, "AW070");
    // small variance closes at once
    const [s2] = await q<{ id: string }>(rc, sql`select app.open_cash_session(${B.orgId}::uuid, 'Main desk', 10000) as id`);
    const [st2] = await q<{ s: string }>(rc, sql`select app.close_cash_session(${s2!.id}::uuid, 10100, null) as s`);
    expect(st2!.s).toBe("closed");
    // exports: permission + audit row
    await expectSqlState(q(rc, sql`select app.record_export(${B.orgId}::uuid, 'vat', '2026-12')`), "42501");
    await q(B.members.auditor!.id, sql`select app.record_export(${B.orgId}::uuid, 'vat', '2026-12')`);
    expect((await admin`select count(*)::int as n from app.audit_logs where organization_id = ${B.orgId} and action = 'finance.export'`)[0]!.n).toBe(1);
  });
});
