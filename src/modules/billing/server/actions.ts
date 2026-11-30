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

/** Academy billing actions (D-055): one dispatcher, a Zod schema per op; every rule is re-checked in SQL. */
const uuid = z.uuid();
const optUuid = z.preprocess((v) => v ?? "", z.union([z.literal(""), z.uuid()])).transform((v) => (v === "" ? null : v));
const optText = (max: number) => z.preprocess((v) => v ?? "", z.string().trim().max(max)).transform((v) => (v === "" ? null : v));
const date = z.string().refine((v) => { try { parseBusinessDate(v); return true; } catch { return false; } });
const optDate = z.preprocess((v) => v ?? "", z.union([z.literal(""), date])).transform((v) => (v === "" ? null : v));
const reason = z.string().trim().min(3).max(500);
const amount = z.preprocess((v) => v ?? "", z.string().trim()).transform((v, ctx) => {
  try {
    const m = parseMajor(v, "AED").amountMinor;
    if (m <= 0n) throw new Error("non-positive");
    return m.toString();
  } catch { ctx.addIssue({ code: "custom", message: "money" }); return z.NEVER; }
});
const unitPrice = z.preprocess((v) => v ?? "", z.string().trim()).transform((v, ctx) => {
  try {
    const m = parseMajor(v, "AED").amountMinor;
    if (m < 0n) throw new Error("negative");
    return m.toString();
  } catch { ctx.addIssue({ code: "custom", message: "money" }); return z.NEVER; }
});
const method = z.enum(["bank_transfer", "cash", "card_terminal", "cheque", "other"]);

type Ctx = { actor: StaffActor; orgId: string };
type Row = Record<string, unknown> | undefined;
type Op = { permission: Permission; schema: z.ZodType; run: (c: Ctx, d: unknown) => SQL; ok: string; to: (r: Row, d: unknown, back: string) => string };
const op = <S extends z.ZodType>(o: { permission: Permission; schema: S; run: (c: Ctx, d: z.output<S>) => SQL; ok: string; to: (r: Row, d: z.output<S>, back: string) => string }): Op =>
  o as unknown as Op;
const inv = (id: string) => `app/academies/invoices/${id}`;

const OPS: Record<string, Op> = {
  "invoice.create": op({
    permission: "invoices.issue",
    schema: z.object({ academyId: uuid, contractId: optUuid, dueDate: optDate, periodStart: optDate, periodEnd: optDate, notes: optText(2000) }),
    run: (_c, d) => sql`select app.create_academy_invoice(${d.academyId}::uuid, ${d.contractId}::uuid, ${d.dueDate}::date,
      ${d.periodStart}::date, ${d.periodEnd}::date, ${d.notes}) as id`,
    ok: "invoiceCreated", to: (r) => inv(String(r?.id)),
  }),
  "invoice.line.add": op({
    permission: "invoices.issue",
    schema: z.object({ invoiceId: uuid, description: z.string().trim().min(2).max(300), quantity: z.coerce.number().int().min(1).max(10000), unitPrice }),
    run: (_c, d) => sql`select app.add_invoice_line(${d.invoiceId}::uuid, ${d.description}, ${d.quantity}, ${d.unitPrice}::bigint) as id`,
    ok: "saved", to: (_r, d) => inv(d.invoiceId),
  }),
  "invoice.line.remove": op({
    permission: "invoices.issue", schema: z.object({ invoiceId: uuid, lineId: uuid }),
    run: (_c, d) => sql`select app.remove_invoice_line(${d.lineId}::uuid) as id`,
    ok: "saved", to: (_r, d) => inv(d.invoiceId),
  }),
  "invoice.update": op({
    permission: "invoices.issue", schema: z.object({ invoiceId: uuid, dueDate: date, notes: optText(2000) }),
    run: (_c, d) => sql`select app.update_invoice_draft(${d.invoiceId}::uuid, ${d.dueDate}::date, ${d.notes}) as id`,
    ok: "saved", to: (_r, d) => inv(d.invoiceId),
  }),
  "invoice.discard": op({
    permission: "invoices.issue", schema: z.object({ invoiceId: uuid }),
    run: (_c, d) => sql`select app.discard_invoice_draft(${d.invoiceId}::uuid) as id`,
    ok: "invoiceDiscarded", to: () => "app/academies/invoices",
  }),
  "invoice.issue": op({
    permission: "invoices.issue", schema: z.object({ invoiceId: uuid }),
    run: (_c, d) => sql`select app.issue_invoice(${d.invoiceId}::uuid) as id`,
    ok: "invoiceIssued", to: (_r, d) => inv(d.invoiceId),
  }),
  "payment.record": op({
    permission: "payments.collect",
    schema: z.object({ academyId: uuid, method, amount, receivedOn: date, reference: optText(120), notes: optText(1000), invoiceId: optUuid }),
    run: (_c, d) => sql`select app.record_payment(${d.academyId}::uuid, ${d.method}, ${d.amount}::bigint, ${d.receivedOn}::date,
      ${d.reference}, ${d.notes}, ${d.invoiceId}::uuid) as id`,
    ok: "paymentRecorded", to: (_r, d, back) => (d.invoiceId ? inv(d.invoiceId) : back),
  }),
  "payment.allocate": op({
    permission: "payments.collect", schema: z.object({ invoiceId: uuid, paymentId: uuid }),
    run: (_c, d) => sql`select app.allocate_payment(${d.paymentId}::uuid, ${d.invoiceId}::uuid, null) as id`,
    ok: "paymentAllocated", to: (_r, d) => inv(d.invoiceId),
  }),
  "payment.reverse": op({
    permission: "invoices.issue", schema: z.object({ paymentId: uuid, reason }),
    run: (_c, d) => sql`select app.reverse_payment(${d.paymentId}::uuid, ${d.reason}) as id`,
    ok: "paymentReversed", to: (_r, _d, back) => back,
  }),
  "credit.issue": op({
    permission: "credit_notes.issue", schema: z.object({ invoiceId: uuid, amount, reason }),
    run: (_c, d) => sql`select app.issue_credit_note(${d.invoiceId}::uuid, ${d.amount}::bigint, ${d.reason}) as id`,
    ok: "creditIssued", to: (_r, d) => inv(d.invoiceId),
  }),
};

const SAFE = /^app\/academies\/(invoices|balances)(\/[0-9a-f-]{36})?(\?[a-z=&_0-9-]*)?$/;

function back(locale: string, target: string, status: Record<string, string>): never {
  const safeTarget = SAFE.test(target) ? target : "app/academies/invoices";
  const [path, query = ""] = safeTarget.split("?");
  const qs = new URLSearchParams(query);
  for (const [k, v] of Object.entries(status)) qs.set(k, v);
  revalidatePath(`/${locale}/app`, "layout");
  redirect(`/${locale}/${path}?${qs}`);
}

export async function billingAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const def = OPS[String(form.get("op"))];
  const actor = await authorize(locale, def?.permission ?? "invoices.issue");
  const ret = String(form.get("back") ?? "app/academies/invoices");
  if (!def) back(locale, ret, { error: "validation" });
  if (!(await checkRateLimit("mutation", actor.userId))) back(locale, ret, { error: "rateLimited" });
  const input: Record<string, unknown> = Object.fromEntries([...form.entries()].filter(([k]) => !["locale", "op", "back"].includes(k) && !k.startsWith("$")));
  const parsed = def!.schema.safeParse(input);
  if (!parsed.success) back(locale, ret, { error: "validation" });
  let target = ret;
  let status: Record<string, string> = { ok: def!.ok };
  try {
    const rows = (await asCurrentUser(actor.claims, (tx) => tx.execute(def!.run({ actor, orgId: actor.organization.organizationId }, parsed.data)))) as unknown as Record<string, unknown>[];
    target = def!.to(rows[0], parsed.data, ret);
  } catch (e) {
    status = { error: errorKey(e) };
  }
  back(locale, target, status);
}
