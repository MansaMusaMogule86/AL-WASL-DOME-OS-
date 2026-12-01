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

/** Finance actions (D-060): one dispatcher, a Zod schema per op; the SQL functions re-check permissions and amounts. */
const uuid = z.uuid();
const optText = (max: number) => z.preprocess((v) => v ?? "", z.string().trim().max(max)).transform((v) => (v === "" ? null : v));
const date = z.string().refine((v) => { try { parseBusinessDate(v); return true; } catch { return false; } });
const money = z.preprocess((v) => v ?? "", z.string().trim()).transform((v, ctx) => {
  try { const m = parseMajor(v, "AED").amountMinor; if (m <= 0n) throw new Error("non-positive"); return m.toString(); }
  catch { ctx.addIssue({ code: "custom", message: "money" }); return z.NEVER; }
});
const method = z.enum(["bank_transfer", "cash", "card_terminal", "cheque", "other"]);
const bookingRef = z.preprocess((v) => String(v ?? "").trim().toUpperCase(), z.string().regex(/^BK-[0-9]{6}-[A-Z0-9]{5}$/));

type Ctx = { actor: StaffActor; orgId: string };
type Row = Record<string, unknown> | undefined;
type Op = { permission: Permission; schema: z.ZodType; run: (c: Ctx, d: unknown) => SQL; ok: string; to: (r: Row, d: unknown, back: string) => string };
const op = <S extends z.ZodType>(o: { permission: Permission; schema: S; run: (c: Ctx, d: z.output<S>) => SQL; ok: string; to: (r: Row, d: z.output<S>, back: string) => string }): Op =>
  o as unknown as Op;

const PAYMENTS = "app/finance/payments";
const INVOICES = "app/finance/invoices";
const REFUNDS = "app/finance/refunds";
const list = (v: unknown) => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]);
const price = z.preprocess((v) => v ?? "", z.string().trim()).transform((v, ctx) => {
  try { const m = parseMajor(v, "AED").amountMinor; if (m < 0n) throw new Error("neg"); return m.toString(); }
  catch { ctx.addIssue({ code: "custom", message: "money" }); return z.NEVER; }
});
const optPrice = z.preprocess((v) => v ?? "", z.string().trim()).transform((v, ctx) => {
  if (v === "") return null;
  try { const m = parseMajor(v, "AED").amountMinor; if (m < 0n) throw new Error("neg"); return m.toString(); }
  catch { ctx.addIssue({ code: "custom", message: "money" }); return z.NEVER; }
});
const optRef = z.preprocess((v) => String(v ?? "").trim().toUpperCase(), z.union([z.literal(""), z.string().regex(/^BK-[0-9]{6}-[A-Z0-9]{5}$/)]))
  .transform((v) => (v === "" ? null : v));
const svcBack = (b: string) => (/^app\/(requests|parties|events\/[0-9a-f-]{36})(\?[a-zA-Z0-9=&:_-]*)?$/.test(b) ? b : "app/requests");
const safeBack = (b: string) => (/^app\/finance\/(pos|addons|inventory)(\?[a-z=&]*)?$/.test(b) ? b : "app/finance/pos");
const receipt = z.preprocess((v) => String(v ?? "").trim().toUpperCase(), z.string().regex(/^[A-Z0-9-]{1,12}-[0-9]{4}-[0-9]{5}$/));

const OPS: Record<string, Op> = {
  "pay.booking": op({
    permission: "payments.collect",
    schema: z.object({ reference: bookingRef, method, amount: money, receivedOn: date, paymentRef: optText(120), notes: optText(1000) }),
    run: (c, d) => sql`select app.record_booking_payment(${c.orgId}::uuid, ${d.reference}, ${d.method}, ${d.amount}::bigint, ${d.receivedOn}::date,
      ${d.paymentRef}, ${d.notes}) as id`,
    ok: "paymentRecorded", to: (r) => `${PAYMENTS}/${String(r?.id)}`,
  }),
  "inv.booking": op({
    permission: "invoices.issue",
    schema: z.object({ reference: bookingRef, billTo: optText(160),
      billToTrn: z.preprocess((v) => String(v ?? "").replace(/\s/g, ""), z.union([z.literal(""), z.string().regex(/^[0-9]{15}$/)])).transform((v) => (v === "" ? null : v)),
      notes: optText(2000) }),
    run: (c, d) => sql`select app.create_booking_invoice(${c.orgId}::uuid, ${d.reference}, ${d.billTo}, ${d.billToTrn}, ${d.notes}) as id`,
    ok: "invoiceDraftCreated", to: (r) => `${INVOICES}/${String(r?.id)}`,
  }),
  "inv.issue": op({
    permission: "invoices.issue", schema: z.object({ invoiceId: uuid }),
    run: (_c, d) => sql`select app.issue_invoice(${d.invoiceId}::uuid) as id`,
    ok: "invoiceIssued", to: (_r, d) => `${INVOICES}/${d.invoiceId}`,
  }),
  "inv.discard": op({
    permission: "invoices.issue", schema: z.object({ invoiceId: uuid }),
    run: (_c, d) => sql`select app.discard_invoice_draft(${d.invoiceId}::uuid), 1 as id`,
    ok: "invoiceDiscarded", to: () => INVOICES,
  }),
  "inv.credit": op({
    permission: "credit_notes.issue", schema: z.object({ invoiceId: uuid, amount: money, reason: z.string().trim().min(3).max(500) }),
    run: (_c, d) => sql`select app.issue_credit_note(${d.invoiceId}::uuid, ${d.amount}::bigint, ${d.reason}) as id`,
    ok: "creditNoteIssued", to: (_r, d) => `${INVOICES}/${d.invoiceId}`,
  }),
  "refund.request": op({
    permission: "refunds.issue",
    schema: z.object({ receipt, amount: money, method, reason: z.string().trim().min(3).max(500) }),
    run: (c, d) => sql`select app.request_refund((select id from app.payments where organization_id = ${c.orgId}::uuid and receipt_number = ${d.receipt}),
      ${d.amount}::bigint, ${d.method}, ${d.reason}) as id`,
    ok: "refundRecorded", to: () => REFUNDS,
  }),
  "refund.decide": op({
    permission: "refunds.approve", schema: z.object({ refundId: uuid, approve: z.enum(["0", "1"]), note: optText(500) }),
    run: (_c, d) => sql`select app.decide_refund(${d.refundId}::uuid, ${d.approve === "1"}, ${d.note}) as id`,
    ok: "refundDecided", to: () => REFUNDS,
  }),
  "refund.threshold": op({
    permission: "refunds.approve", schema: z.object({ threshold: z.preprocess((v) => v ?? "", z.string().trim()).transform((v, ctx) => {
      try { const m = parseMajor(v, "AED").amountMinor; if (m < 0n) throw new Error("neg"); return m.toString(); }
      catch { ctx.addIssue({ code: "custom", message: "money" }); return z.NEVER; } }) }),
    run: (c, d) => sql`insert into app.finance_settings (organization_id, refund_approval_minor, updated_by)
      values (${c.orgId}::uuid, ${d.threshold}::bigint, ${c.actor.userId}::uuid)
      on conflict (organization_id) do update set refund_approval_minor = excluded.refund_approval_minor, updated_by = excluded.updated_by
      returning organization_id`,
    ok: "saved", to: () => REFUNDS,
  }),
  "product.create": op({
    permission: "inventory.manage",
    schema: z.object({ kind: z.enum(["addon", "good"]), nameEn: z.string().trim().min(2).max(120), nameAr: optText(120), category: optText(60),
      sku: z.preprocess((v) => String(v ?? "").trim().toUpperCase(), z.union([z.literal(""), z.string().regex(/^[A-Z0-9-]{2,24}$/)])).transform((v) => (v === "" ? null : v)),
      price, trackStock: z.preprocess((v) => v === "on" || v === "1", z.boolean()),
      reorderLevel: z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().int().min(0).max(100000).nullable()) }),
    run: (c, d) => sql`insert into app.products (organization_id, kind, sku, name_en, name_ar, category, price_minor, track_stock, reorder_level, created_by)
      values (${c.orgId}::uuid, ${d.kind}, ${d.sku}, ${d.nameEn}, ${d.nameAr}, ${d.category}, ${d.price}::bigint, ${d.kind === "good" && d.trackStock},
              ${d.reorderLevel}::int, ${c.actor.userId}::uuid) returning id`,
    ok: "productCreated", to: (_r, _d, b) => safeBack(b.split("?")[0]!),
  }),
  "product.update": op({
    permission: "inventory.manage", schema: z.object({ productId: uuid, price: optPrice, active: z.enum(["", "0", "1"]).optional() }),
    run: (c, d) => sql`update app.products set price_minor = coalesce(${d.price}::bigint, price_minor),
      active = case ${d.active ?? ""} when '1' then true when '0' then false else active end
      where id = ${d.productId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: (_r, _d, b) => safeBack(b.split("?")[0]!),
  }),
  "stock.record": op({
    permission: "inventory.manage",
    schema: z.object({ productId: uuid, reason: z.enum(["purchase", "adjustment", "return", "waste"]),
      quantity: z.coerce.number().int().min(-100000).max(100000).refine((n) => n !== 0), unitCost: optPrice, note: optText(300) }),
    run: (_c, d) => sql`select app.record_stock(${d.productId}::uuid, ${d.reason === "waste" ? -Math.abs(d.quantity) : d.quantity}::int, ${d.reason},
      ${d.unitCost}::bigint, ${d.note}) as id`,
    ok: "stockRecorded", to: () => "app/finance/inventory",
  }),
  "sale.create": op({
    permission: "pos.sell",
    schema: z.object({ product: z.preprocess(list, z.array(uuid).max(50)), quantity: z.preprocess(list, z.array(z.coerce.number().int().min(0).max(1000)).max(50)),
      method: z.enum(["cash", "card_terminal", "bank_transfer", "other"]), booking: optRef, paymentRef: optText(120) })
      .refine((d) => d.product.length === d.quantity.length),
    run: (c, d) => {
      const items = d.product.map((p, i) => [p, d.quantity[i] ?? 0] as const).filter(([, n]) => n > 0);
      return sql`select app.create_pos_sale(${c.orgId}::uuid, ${`{${items.map((x) => x[0]).join(",")}}`}::uuid[],
        ${`{${items.map((x) => x[1]).join(",")}}`}::int[], ${d.method}, ${d.booking}, ${d.paymentRef}) as id`;
    },
    ok: "saleRecorded", to: (_r, _d, b) => safeBack(b.split("?")[0]!),
  }),
  "sale.void": op({
    permission: "invoices.issue", schema: z.object({ saleId: uuid, reason: z.string().trim().min(3).max(500) }),
    run: (_c, d) => sql`select app.void_pos_sale(${d.saleId}::uuid, ${d.reason}) as id`,
    ok: "saleVoided", to: (_r, _d, b) => safeBack(b.split("?")[0]!),
  }),
  "expense.record": op({
    permission: "expenses.record",
    schema: z.object({ date, category: z.enum(["utilities", "maintenance", "staff", "rent", "marketing", "supplies", "equipment", "cleaning", "professional_fees",
      "bank_fees", "stock_purchase", "other"]), supplier: z.string().trim().min(2).max(160),
      supplierTrn: z.preprocess((v) => String(v ?? "").replace(/\s/g, ""), z.union([z.literal(""), z.string().regex(/^[0-9]{15}$/)])).transform((v) => (v === "" ? null : v)),
      description: optText(500), supplierInvoice: optText(60), total: money, vat: optPrice, vatMode: z.enum(["none", "standard", "amount"]),
      method: z.enum(["cash", "bank_transfer", "card", "cheque", "other"]), fromDrawer: z.preprocess((v) => v === "on" || v === "1", z.boolean()) }),
    run: (c, d) => sql`select app.record_expense(${c.orgId}::uuid, ${d.date}::date, ${d.category}, ${d.supplier}, ${d.supplierTrn}, ${d.description},
      ${d.supplierInvoice}, ${d.total}::bigint, ${d.vatMode === "amount" ? d.vat ?? "0" : d.vatMode === "none" ? "0" : null}::bigint,
      ${d.vatMode === "standard" ? 500 : null}::int, ${d.method}, ${d.fromDrawer}) as id`,
    ok: "expenseRecorded", to: () => "app/finance/expenses",
  }),
  "expense.void": op({
    permission: "expenses.record", schema: z.object({ expenseId: uuid, reason: z.string().trim().min(3).max(500) }),
    run: (_c, d) => sql`select app.void_expense(${d.expenseId}::uuid, ${d.reason}) as id`,
    ok: "expenseVoided", to: () => "app/finance/expenses",
  }),
  "cash.open": op({
    permission: "cash.manage", schema: z.object({ register: optText(60), float: price }),
    run: (c, d) => sql`select app.open_cash_session(${c.orgId}::uuid, ${d.register}, ${d.float}::bigint) as id`,
    ok: "drawerOpened", to: () => "app/finance/reconciliation",
  }),
  "cash.close": op({
    permission: "cash.manage", schema: z.object({ sessionId: uuid, counted: price, note: optText(500) }),
    run: (_c, d) => sql`select app.close_cash_session(${d.sessionId}::uuid, ${d.counted}::bigint, ${d.note}) as id`,
    ok: "drawerClosed", to: () => "app/finance/reconciliation",
  }),
  "cash.approve": op({
    permission: "invoices.issue", schema: z.object({ sessionId: uuid, note: z.string().trim().min(3).max(500) }),
    run: (_c, d) => sql`select app.approve_cash_session(${d.sessionId}::uuid, ${d.note}) as id`,
    ok: "drawerApproved", to: () => "app/finance/reconciliation",
  }),
  "cash.variance": op({
    permission: "invoices.issue", schema: z.object({ limit: price }),
    run: (c, d) => sql`insert into app.finance_settings (organization_id, cash_variance_minor, updated_by) values (${c.orgId}::uuid, ${d.limit}::bigint, ${c.actor.userId}::uuid)
      on conflict (organization_id) do update set cash_variance_minor = excluded.cash_variance_minor, updated_by = excluded.updated_by returning organization_id`,
    ok: "saved", to: () => "app/finance/reconciliation",
  }),
  "svc.request": op({
    permission: "bookings.read",
    schema: z.object({ target: z.string().regex(/^(party|event|game|booking):[0-9a-f-]{36}$/).optional(), reference: optRef,
      productId: z.preprocess((v) => v ?? "", z.union([z.literal(""), uuid])).transform((v) => (v === "" ? null : v)),
      itemName: optText(120), quantity: z.coerce.number().int().min(1).max(1000), notes: optText(1000) })
      .refine((d) => (d.target || d.reference) && (d.productId || d.itemName)),
    run: (c, d) => {
      const [kind, id] = (d.target ?? "booking:").split(":");
      const target = d.target ? sql`${id}::uuid` : sql`(select id from app.bookings where organization_id = ${c.orgId}::uuid and reference = ${d.reference})`;
      return sql`select app.request_service(${c.orgId}::uuid, ${d.target ? kind! : "booking"}, ${target}, ${d.productId}::uuid,
        ${d.productId ? null : d.itemName}, ${d.quantity}::int, ${d.notes}) as id`;
    },
    ok: "requestRecorded", to: (_r, _d, b) => svcBack(b),
  }),
  "svc.update": op({
    permission: "bookings.read",
    schema: z.object({ requestId: uuid, status: z.enum(["confirmed", "declined", "delivered", "cancelled"]), note: optText(500), price: optPrice }),
    run: (_c, d) => sql`select app.update_service_request(${d.requestId}::uuid, ${d.status}, ${d.note}, ${d.status === "confirmed" ? d.price : null}::bigint) as id`,
    ok: "requestUpdated", to: (_r, _d, b) => svcBack(b),
  }),
  "svc.charge": op({
    permission: "pos.sell", schema: z.object({ requestId: uuid, method: z.enum(["cash", "card_terminal", "bank_transfer", "other"]) }),
    run: (_c, d) => sql`select app.charge_service_request(${d.requestId}::uuid, ${d.method}, null) as id`,
    ok: "requestCharged", to: (_r, _d, b) => svcBack(b),
  }),
  "svc.item": op({
    permission: "inventory.manage",
    schema: z.object({ kind: z.enum(["service", "addon", "good"]), nameEn: z.string().trim().min(2).max(120), nameAr: optText(120), category: optText(60),
      price: optPrice, onRequest: z.preprocess((v) => v === "on" || v === "1", z.boolean()), description: optText(500),
      leadTime: z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().int().min(0).max(720).nullable()) })
      .refine((d) => d.onRequest || d.price != null),
    run: (c, d) => sql`insert into app.products (organization_id, kind, name_en, name_ar, category, price_minor, requestable, price_on_request, lead_time_hours,
      description, created_by) values (${c.orgId}::uuid, ${d.kind}, ${d.nameEn}, ${d.nameAr}, ${d.category}, ${d.price ?? "0"}::bigint, true, ${d.onRequest},
      ${d.leadTime}::int, ${d.description}, ${c.actor.userId}::uuid) returning id`,
    ok: "productCreated", to: () => "app/requests",
  }),
  "svc.itemActive": op({
    permission: "inventory.manage", schema: z.object({ productId: uuid, active: z.enum(["0", "1"]) }),
    run: (c, d) => sql`update app.products set active = ${d.active === "1"} where id = ${d.productId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: () => "app/requests",
  }),
  "pay.reverse": op({
    permission: "invoices.issue", schema: z.object({ paymentId: uuid, reason: z.string().trim().min(3).max(500) }),
    run: (_c, d) => sql`select app.reverse_payment(${d.paymentId}::uuid, ${d.reason}) as id`,
    ok: "paymentReversed", to: (_r, d) => `${PAYMENTS}/${d.paymentId}`,
  }),
};

const SAFE = /^app\/(finance\/(revenue|invoices|payments|refunds|pos|inventory|addons|expenses|reconciliation|reports)(\/[0-9a-f-]{36})?|requests|parties|events\/[0-9a-f-]{36})(\?[a-zA-Z0-9=&_%.:+-]*)?$/;

function back(locale: string, target: string, status: Record<string, string>): never {
  const safe = SAFE.test(target) ? target : PAYMENTS;
  const [path, query = ""] = safe.split("?");
  const qs = new URLSearchParams(query);
  for (const k of ["ok", "error"]) qs.delete(k);
  for (const [k, v] of Object.entries(status)) qs.set(k, v);
  revalidatePath(`/${locale}/app`, "layout");
  redirect(`/${locale}/${path}?${qs}`);
}

export async function financeAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const def = OPS[String(form.get("op"))];
  const actor = await authorize(locale, def?.permission ?? "invoices.issue");
  const ret = String(form.get("back") ?? PAYMENTS);
  if (!def) back(locale, ret, { error: "validation" });
  if (!(await checkRateLimit("mutation", actor.userId))) back(locale, ret, { error: "rateLimited" });
  const input: Record<string, unknown> = {};
  for (const [k, v] of form.entries()) {
    if (["locale", "op", "back"].includes(k) || k.startsWith("$")) continue;
    input[k] = k in input ? [...(Array.isArray(input[k]) ? (input[k] as unknown[]) : [input[k]]), v] : v;
  }
  const parsed = def!.schema.safeParse(input);
  if (!parsed.success) back(locale, ret, { error: "validation" });
  let target = ret;
  let status: Record<string, string> = { ok: def!.ok };
  try {
    const rows = (await asCurrentUser(actor.claims, (tx) => tx.execute(def!.run({ actor, orgId: actor.organization.organizationId }, parsed.data)))) as unknown as Record<string, unknown>[];
    if (!rows[0]) throw Object.assign(new Error("not found"), { code: "AW023" });
    target = def!.to(rows[0], parsed.data, ret);
  } catch (e) {
    status = { error: errorKey(e) };
  }
  back(locale, target, status);
}
