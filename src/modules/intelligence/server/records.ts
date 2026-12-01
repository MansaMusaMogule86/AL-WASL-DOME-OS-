import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";

/**
 * D-062: typed, read-only record access for Al Wasl Intelligence. The model never writes SQL: it names an ENTITY from
 * this whitelist, columns are checked against the catalogue the signed-in user can see, values are always bound
 * parameters, and every statement runs as the user (RLS + permissions). Write access does NOT exist here.
 */
export const ENTITIES = {
  customers: { table: "customers", about: "CRM contacts (name, phone, email, consent, status active/archived)", link: "app/customers/{id}" },
  bookings: { table: "bookings", about: "pitch bookings; starts_at/ends_at are derived from period", link: "app/reservations/{id}" },
  memberships: { table: "memberships", about: "customer memberships (plan, dates, status)" },
  membership_plans: { table: "membership_plans", about: "membership plans and prices" },
  customer_packages: { table: "customer_packages", about: "session packages sold to customers" },
  customer_guardians: { table: "customer_guardians", about: "guardian ↔ dependent links" },
  loyalty_entries: { table: "loyalty_entries", about: "loyalty points ledger" },
  customer_credit_entries: { table: "customer_credit_entries", about: "customer credit ledger" },
  communications: { table: "communications", about: "logged WhatsApp / e-mail / call messages" },
  academies: { table: "academies", about: "academy directory", link: "app/academies/{id}" },
  academy_contacts: { table: "academy_contacts", about: "academy contact people" },
  academy_contracts: { table: "academy_contracts", about: "academy contracts (terms)" },
  academy_camps: { table: "academy_camps", about: "academy camps" },
  teams: { table: "teams", about: "teams", link: "app/teams/{id}" },
  games: { table: "games", about: "pickup games", link: "app/games/{id}" },
  game_registrations: { table: "game_registrations", about: "players registered to games" },
  competitions: { table: "competitions", about: "leagues and tournaments" },
  matches: { table: "matches", about: "competition matches" },
  events: { table: "events", about: "events", link: "app/events/{id}" },
  event_ticket_types: { table: "event_ticket_types", about: "ticket types per event" },
  event_tickets: { table: "event_tickets", about: "issued tickets" },
  parties: { table: "parties", about: "birthday / private parties" },
  party_packages: { table: "party_packages", about: "party packages" },
  invoices: { table: "invoices", about: "tax invoices (academy and booking)", link: "app/finance/invoices/{id}" },
  invoice_lines: { table: "invoice_lines", about: "invoice lines" },
  payments: { table: "payments", about: "recorded payments / receipts", link: "app/finance/payments/{id}" },
  credit_notes: { table: "credit_notes", about: "credit notes" },
  refunds: { table: "refunds", about: "refunds (two-person approval)" },
  products: { table: "products", about: "add-ons, goods and requestable services" },
  stock_movements: { table: "stock_movements", about: "inventory movements" },
  pos_sales: { table: "pos_sales", about: "point-of-sale sales" },
  pos_sale_lines: { table: "pos_sale_lines", about: "point-of-sale sale lines" },
  expenses: { table: "expenses", about: "expenses" },
  cash_sessions: { table: "cash_sessions", about: "cash drawer sessions" },
  service_requests: { table: "service_requests", about: "requested extras (drinks, speakers, DJ…)" },
  affiliates: { table: "affiliates", about: "affiliates" },
  commissions: { table: "commissions", about: "affiliate commissions" },
  affiliate_payouts: { table: "affiliate_payouts", about: "affiliate payouts" },
  partners: { table: "partners", about: "partners" },
  partner_offers: { table: "partner_offers", about: "partner offers" },
  voucher_redemptions: { table: "voucher_redemptions", about: "voucher redemptions" },
  coupons: { table: "coupons", about: "coupons" },
  coupon_redemptions: { table: "coupon_redemptions", about: "coupon uses" },
  promotions: { table: "promotions", about: "promotions" },
  campaigns: { table: "campaigns", about: "marketing campaigns" },
  automation_rules: { table: "automation_rules", about: "marketing automations" },
  facilities: { table: "facilities", about: "facilities" },
  facility_resources: { table: "facility_resources", about: "bookable resources (pitches); code e.g. PITCH-1" },
  pricing_rules: { table: "pricing_rules", about: "prices per resource / time" },
  staff_profiles: { table: "staff_profiles", about: "staff members" },
  audit_logs: { table: "audit_logs", about: "audit trail (needs audit.read)" },
} as const satisfies Record<string, { table: string; about: string; link?: string }>;

export type EntityKey = keyof typeof ENTITIES;
export const entityKey = z.enum(Object.keys(ENTITIES) as [EntityKey, ...EntityKey[]]);

/** Never returned to the model, never filterable. */
const HIDDEN = /(token|secret|hash|password|signature|^qr_|_qr$)/;
/** Columns computed on top of the row. */
const VIRTUAL: Partial<Record<EntityKey, Record<string, { expr: string; udt: string }>>> = {
  bookings: { starts_at: { expr: "lower(t.period)", udt: "timestamptz" }, ends_at: { expr: "upper(t.period)", udt: "timestamptz" } },
};

type Column = { name: string; udt: string; expr: SQL };
type Row = Record<string, unknown>;

async function columns(actor: StaffActor, entity: EntityKey): Promise<Map<string, Column>> {
  const table = ENTITIES[entity].table;
  const rows = (await asCurrentUser(actor.claims, (tx) => tx.execute(sql`
    select column_name, udt_name from information_schema.columns
     where table_schema = 'app' and table_name = ${table} order by ordinal_position`))) as unknown as Row[];
  const out = new Map<string, Column>();
  for (const r of rows) {
    const name = String(r.column_name);
    const udt = String(r.udt_name);
    if (HIDDEN.test(name) || !/^[a-z_][a-z0-9_]*$/.test(name) || !/^_?[a-z0-9_]+$/.test(udt)) continue;
    out.set(name, { name, udt, expr: sql.raw(`t."${name}"`) });
  }
  for (const [name, v] of Object.entries(VIRTUAL[entity] ?? {})) out.set(name, { name, udt: v.udt, expr: sql.raw(v.expr) });
  return out;
}

const scalar = z.union([z.string().max(200), z.number(), z.boolean()]);
export const filterSchema = z.object({
  column: z.string().max(63),
  op: z.enum(["eq", "neq", "gt", "gte", "lt", "lte", "contains", "in", "is_null", "not_null"]),
  value: z.union([scalar, z.array(scalar).max(50)]).optional(),
});
export type Filter = z.infer<typeof filterSchema>;

const NUMERIC = new Set(["int2", "int4", "int8", "numeric", "float4", "float8"]);
const ORDERED = new Set([...NUMERIC, "date", "timestamptz", "timestamp", "time", "text", "varchar"]);

export class RecordQueryError extends Error {}

function cast(col: Column, v: unknown): SQL {
  if (col.udt.startsWith("_") || ["tstzrange", "jsonb", "json"].includes(col.udt)) {
    throw new RecordQueryError(`column ${col.name} (${col.udt}) cannot be compared; use contains`);
  }
  return sql`${typeof v === "boolean" || typeof v === "number" ? String(v) : v}::${sql.raw(col.udt)}`;
}

function where(entity: EntityKey, actor: StaffActor, cols: Map<string, Column>, filters: Filter[]): SQL {
  const parts: SQL[] = [sql`t.organization_id = ${actor.organization.organizationId}::uuid`];
  for (const f of filters) {
    const col = cols.get(f.column);
    if (!col) throw new RecordQueryError(`unknown column "${f.column}" on ${entity}; call describe_entity first`);
    const v = f.value;
    const one = () => {
      if (v === undefined || Array.isArray(v)) throw new RecordQueryError(`filter on ${f.column} needs a single value`);
      return v;
    };
    switch (f.op) {
      case "is_null": parts.push(sql`${col.expr} is null`); break;
      case "not_null": parts.push(sql`${col.expr} is not null`); break;
      case "contains": {
        const s = String(one()).replace(/[%_\\]/g, (c) => `\\${c}`);
        parts.push(sql`${col.expr}::text ilike ${`%${s}%`}`);
        break;
      }
      case "in": {
        if (!Array.isArray(v) || v.length === 0) throw new RecordQueryError(`"in" on ${f.column} needs a list`);
        parts.push(sql`${col.expr} in (${sql.join(v.map((x) => cast(col, x)), sql`, `)})`);
        break;
      }
      default: {
        if (!["eq", "neq"].includes(f.op) && !ORDERED.has(col.udt)) throw new RecordQueryError(`${f.column} cannot be range-compared`);
        const o = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" }[f.op];
        parts.push(sql`${col.expr} ${sql.raw(o)} ${cast(col, one())}`);
      }
    }
  }
  return sql.join(parts, sql` and `);
}

/** bigint minor units → "123.45" (string arithmetic, no floats; rule 6). */
export function minorToMajor(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v);
  if (!/^-?\d+$/.test(s)) return null;
  const neg = s.startsWith("-");
  const d = (neg ? s.slice(1) : s).padStart(3, "0");
  return `${neg ? "-" : ""}${d.slice(0, -2)}.${d.slice(-2)}`;
}

function clean(row: Row, entity: EntityKey): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) {
    if (HIDDEN.test(k) || k === "organization_id") continue;
    out[k] = v;
    if (k.endsWith("_minor")) out[`${k.slice(0, -6)}_major`] = minorToMajor(v);
  }
  const link = (ENTITIES[entity] as { link?: string }).link;
  if (link && typeof row.id === "string") out.app_path = link.replace("{id}", row.id);
  return out;
}

export async function describeEntity(actor: StaffActor, entity: EntityKey) {
  const cols = await columns(actor, entity);
  if (cols.size === 0) return { entity, accessible: false, columns: [] };
  return { entity, about: ENTITIES[entity].about, accessible: true, columns: [...cols.values()].map((c) => ({ name: c.name, type: c.udt })) };
}

export async function queryRecords(actor: StaffActor, q: {
  entity: EntityKey; filters?: Filter[]; columns?: string[]; order_by?: string; direction?: "asc" | "desc"; limit?: number; offset?: number;
}) {
  const cols = await columns(actor, q.entity);
  if (cols.size === 0) throw new RecordQueryError(`no access to ${q.entity}`);
  const w = where(q.entity, actor, cols, q.filters ?? []);
  const orderCol = q.order_by ? cols.get(q.order_by) : cols.get("created_at") ?? cols.get("id");
  if (q.order_by && !orderCol) throw new RecordQueryError(`unknown order_by column "${q.order_by}"`);
  const pick = q.columns?.length ? q.columns : null;
  if (pick) for (const c of pick) if (!cols.has(c)) throw new RecordQueryError(`unknown column "${c}" on ${q.entity}`);
  const virt = Object.entries(VIRTUAL[q.entity] ?? {});
  const extra = virt.length ? sql` || jsonb_build_object(${sql.join(virt.map(([k, v]) => sql`${k}::text, ${sql.raw(v.expr)}`), sql`, `)})` : sql``;
  const limit = Math.min(Math.max(q.limit ?? 25, 1), 100);
  const table = sql.raw(`app."${ENTITIES[q.entity].table}"`);
  const [rows, count] = await asCurrentUser(actor.claims, async (tx) => [
    (await tx.execute(sql`select to_jsonb(t)${extra} as r from ${table} t where ${w}
       order by ${orderCol!.expr} ${sql.raw(q.direction === "asc" ? "asc" : "desc")} nulls last limit ${limit} offset ${q.offset ?? 0}`)) as unknown as Row[],
    (await tx.execute(sql`select count(*)::int as n from ${table} t where ${w}`)) as unknown as Row[],
  ]);
  const records = rows.map((r) => {
    const full = clean(r.r as Row, q.entity);
    if (!pick) return full;
    const o: Row = { id: full.id };
    for (const c of pick) {
      o[c] = full[c];
      if (c.endsWith("_minor")) o[`${c.slice(0, -6)}_major`] = full[`${c.slice(0, -6)}_major`];
    }
    if (full.app_path) o.app_path = full.app_path;
    return o;
  });
  return { entity: q.entity, total: Number(count[0]?.n ?? 0), returned: records.length, records };
}

export async function aggregateRecords(actor: StaffActor, q: {
  entity: EntityKey; filters?: Filter[]; group_by?: string; bucket?: "day" | "week" | "month";
  metrics: { fn: "count" | "sum" | "avg" | "min" | "max"; column?: string }[];
}) {
  const cols = await columns(actor, q.entity);
  if (cols.size === 0) throw new RecordQueryError(`no access to ${q.entity}`);
  const w = where(q.entity, actor, cols, q.filters ?? []);
  const metricSql = q.metrics.map((m, i) => {
    const alias = sql.raw(`m${i}`);
    if (m.fn === "count" && !m.column) return sql`count(*)::text as ${alias}`;
    const col = m.column ? cols.get(m.column) : undefined;
    if (!col) throw new RecordQueryError(`metric ${m.fn} needs a known column`);
    if ((m.fn === "sum" || m.fn === "avg") && !NUMERIC.has(col.udt)) throw new RecordQueryError(`${m.fn} needs a numeric column`);
    if (m.fn === "count") return sql`count(${col.expr})::text as ${alias}`;
    if (m.fn === "avg") return sql`round(avg(${col.expr}))::text as ${alias}`;
    return sql`${sql.raw(m.fn)}(${col.expr})::text as ${alias}`;
  });
  let group: SQL | null = null;
  if (q.group_by) {
    const g = cols.get(q.group_by);
    if (!g) throw new RecordQueryError(`unknown group_by column "${q.group_by}"`);
    group = q.bucket
      ? ["timestamptz", "timestamp", "date"].includes(g.udt)
        ? sql`(date_trunc(${q.bucket}, ${g.udt === "timestamptz" ? sql`${g.expr} at time zone 'Asia/Dubai'` : g.expr}))::date::text`
        : (() => { throw new RecordQueryError("bucket needs a date / timestamp column"); })()
      : sql`${g.expr}::text`;
  }
  const table = sql.raw(`app."${ENTITIES[q.entity].table}"`);
  const rows = (await asCurrentUser(actor.claims, (tx) => tx.execute(group
    ? sql`select ${group} as g, ${sql.join(metricSql, sql`, `)} from ${table} t where ${w} group by 1 order by 1 limit 200`
    : sql`select ${sql.join(metricSql, sql`, `)} from ${table} t where ${w}`))) as unknown as Row[];
  return {
    entity: q.entity,
    group_by: q.group_by ? `${q.group_by}${q.bucket ? ` (${q.bucket}, Asia/Dubai)` : ""}` : null,
    rows: rows.map((r) => {
      const o: Row = group ? { group: r.g } : {};
      q.metrics.forEach((m, i) => {
        const key = `${m.fn}${m.column ? `_${m.column}` : ""}`;
        o[key] = r[`m${i}`];
        if (m.column?.endsWith("_minor") && m.fn !== "count") o[`${key.slice(0, -6)}_major`] = minorToMajor(r[`m${i}`]);
      });
      return o;
    }),
  };
}
