import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";

/** Affiliates & commissions read models (D-058). RLS does the scoping; every query is also filtered by organization. */
type Row = Record<string, unknown>;
const run = (actor: StaffActor, q: SQL) => asCurrentUser(actor.claims, async (tx) => (await tx.execute(q)) as unknown as Row[]);
const org = (a: StaffActor) => sql`${a.organization.organizationId}::uuid`;
const str = (v: unknown) => (v == null ? null : String(v));

export interface AffiliateRow {
  id: string; displayName: string; category: string; contactName: string | null; phone: string | null; email: string | null;
  status: string; payoutMethod: string; joinedOn: string; notes: string | null; isDemo: boolean;
}
const toAffiliate = (r: Row): AffiliateRow => ({
  id: String(r.id), displayName: String(r.display_name), category: String(r.category), contactName: str(r.contact_name),
  phone: str(r.phone), email: str(r.email), status: String(r.status), payoutMethod: String(r.payout_method),
  joinedOn: String(r.joined_on).slice(0, 10), notes: str(r.notes), isDemo: Boolean(r.is_demo),
});

export async function listAffiliates(actor: StaffActor, f: { status?: string; category?: string; q?: string } = {}) {
  const rows = await run(actor, sql`
    select a.* from app.affiliates a
     where a.organization_id = ${org(actor)}
       ${f.status ? sql`and a.status = ${f.status}` : sql``}
       ${f.category ? sql`and a.category = ${f.category}` : sql``}
       ${f.q ? sql`and (a.display_name ilike ${"%" + f.q + "%"} or coalesce(a.contact_name,'') ilike ${"%" + f.q + "%"} or coalesce(a.phone,'') ilike ${"%" + f.q + "%"})` : sql``}
     order by (a.status = 'active') desc, lower(a.display_name)`);
  return rows.map(toAffiliate);
}

export async function affiliateCounts(actor: StaffActor) {
  const [r] = await run(actor, sql`select count(*)::int as total, count(*) filter (where status = 'active')::int as active,
      count(*) filter (where status = 'suspended')::int as suspended from app.affiliates where organization_id = ${org(actor)}`);
  return { total: Number(r?.total ?? 0), active: Number(r?.active ?? 0), suspended: Number(r?.suspended ?? 0) };
}

export async function getAffiliate(actor: StaffActor, id: string) {
  const [r] = await run(actor, sql`select * from app.affiliates where id = ${id}::uuid and organization_id = ${org(actor)}`);
  return r ? toAffiliate(r) : null;
}
