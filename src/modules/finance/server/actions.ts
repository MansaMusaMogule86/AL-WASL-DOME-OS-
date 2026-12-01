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
      on conflict (organization_id) do update set refund_approval_minor = excluded.refund_approval_minor, updated_by = excluded.updated_by, updated_at = now()
      returning organization_id`,
    ok: "saved", to: () => REFUNDS,
  }),
  "pay.reverse": op({
    permission: "invoices.issue", schema: z.object({ paymentId: uuid, reason: z.string().trim().min(3).max(500) }),
    run: (_c, d) => sql`select app.reverse_payment(${d.paymentId}::uuid, ${d.reason}) as id`,
    ok: "paymentReversed", to: (_r, d) => `${PAYMENTS}/${d.paymentId}`,
  }),
};

const SAFE = /^app\/finance\/(revenue|invoices|payments|refunds|pos|inventory|addons|expenses|reconciliation|reports)(\/[0-9a-f-]{36})?(\?[a-zA-Z0-9=&_%.+-]*)?$/;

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
