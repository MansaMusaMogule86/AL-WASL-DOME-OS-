import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";

/** Communications desk, loyalty and customer credits read models (D-056). RLS does the scoping. */
type Row = Record<string, unknown>;
const run = (actor: StaffActor, q: SQL) => asCurrentUser(actor.claims, async (tx) => (await tx.execute(q)) as unknown as Row[]);
const org = (a: StaffActor) => sql`${a.organization.organizationId}::uuid`;
const str = (v: unknown) => (v == null ? null : String(v));
const iso = (v: unknown) => (v == null ? null : new Date(String(v)).toISOString());
const minor = (v: unknown) => (v == null ? "0" : String(v));

// --------------------------------------------------------------- communications
export async function listTemplates(actor: StaffActor) {
  const rows = await run(actor, sql`select * from app.message_templates where organization_id = ${org(actor)} order by active desc, lower(name)`);
  return rows.map((r) => ({ id: String(r.id), name: String(r.name), channel: String(r.channel), subject: str(r.subject),
    bodyEn: String(r.body_en), bodyAr: str(r.body_ar), active: Boolean(r.active) }));
}

export async function listCommunications(actor: StaffActor, academyId?: string) {
  const rows = await run(actor, sql`
    select c.*, a.name_en, a.name_ar, t.name as template_name, p.full_name as staff_name
      from app.communications c left join app.academies a on a.id = c.academy_id
      left join app.message_templates t on t.id = c.template_id left join app.profiles p on p.id = c.created_by
     where c.organization_id = ${org(actor)} ${academyId ? sql`and c.academy_id = ${academyId}::uuid` : sql``}
     order by c.created_at desc limit 200`);
  return rows.map((r) => ({ id: String(r.id), academyId: str(r.academy_id), academyEn: str(r.name_en), academyAr: str(r.name_ar),
    contactName: str(r.contact_name), contactPhone: str(r.contact_phone), contactEmail: str(r.contact_email), channel: String(r.channel),
    direction: String(r.direction), subject: str(r.subject), body: String(r.body), templateName: str(r.template_name),
    staffName: str(r.staff_name), createdAt: String(iso(r.created_at)) }));
}

export async function commsTargets(actor: StaffActor) {
  const academies = await run(actor, sql`select id, name_en, name_ar from app.academies where organization_id = ${org(actor)} order by lower(name_en)`);
  const contacts = await run(actor, sql`select id, academy_id, full_name, role, phone, email, is_primary from app.academy_contacts
    where organization_id = ${org(actor)} and archived_at is null order by is_primary desc, lower(full_name)`);
  return {
    academies: academies.map((a) => ({ id: String(a.id), nameEn: String(a.name_en), nameAr: str(a.name_ar) })),
    contacts: contacts.map((c) => ({ id: String(c.id), academyId: String(c.academy_id), name: String(c.full_name), role: String(c.role),
      phone: str(c.phone), email: str(c.email) })),
  };
}

/** Outstanding balance for the {outstanding} placeholder; null when the viewer cannot see billing. */
export async function academyOutstanding(actor: StaffActor, academyId: string) {
  const [r] = await run(actor, sql`select outstanding_minor from app.academy_balances where academy_id = ${academyId}::uuid`);
  return r ? minor(r.outstanding_minor) : null;
}

// ---------------------------------------------------------------------- loyalty
export async function loyaltyOverview(actor: StaffActor) {
  const [s] = await run(actor, sql`select * from app.loyalty_settings where organization_id = ${org(actor)}`);
  const rewards = await run(actor, sql`select r.*, (select count(*) from app.loyalty_entries e where e.reward_id = r.id)::int as redeemed
    from app.loyalty_rewards r where r.organization_id = ${org(actor)} order by r.active desc, r.points_cost`);
  const leaders = await run(actor, sql`select * from app.loyalty_balances where organization_id = ${org(actor)} and (points <> 0 or lifetime_earned > 0)
    order by points desc, lower(full_name) limit 50`);
  const [tot] = await run(actor, sql`select coalesce(sum(points), 0)::int as points, count(*) filter (where points > 0)::int as members,
    coalesce(sum(case when kind = 'redeem' then -points else 0 end), 0)::int as redeemed from app.loyalty_entries where organization_id = ${org(actor)}`);
  return {
    settings: { enabled: s ? Boolean(s.enabled) : true, pointsPerVisit: s ? Number(s.points_per_visit) : 10,
      silverAt: s ? Number(s.silver_at) : 500, goldAt: s ? Number(s.gold_at) : 1500 },
    rewards: rewards.map((r) => ({ id: String(r.id), nameEn: String(r.name_en), nameAr: str(r.name_ar), pointsCost: Number(r.points_cost),
      description: str(r.description), active: Boolean(r.active), redeemed: Number(r.redeemed) })),
    leaders: leaders.map((l) => ({ customerId: String(l.customer_id), name: String(l.full_name), phone: str(l.phone), points: Number(l.points),
      lifetime: Number(l.lifetime_earned), tier: String(l.tier), lastActivity: iso(l.last_activity) })),
    totals: { points: Number(tot?.points ?? 0), members: Number(tot?.members ?? 0), redeemed: Number(tot?.redeemed ?? 0) },
  };
}

export async function customerLoyalty(actor: StaffActor, customerId: string) {
  const [b] = await run(actor, sql`select * from app.loyalty_balances where customer_id = ${customerId}::uuid and organization_id = ${org(actor)}`);
  if (!b) return null;
  const entries = await run(actor, sql`select * from app.loyalty_entries where customer_id = ${customerId}::uuid order by created_at desc limit 100`);
  return { customerId, name: String(b.full_name), phone: str(b.phone), points: Number(b.points), lifetime: Number(b.lifetime_earned), tier: String(b.tier),
    entries: entries.map((e) => ({ id: String(e.id), points: Number(e.points), kind: String(e.kind), reason: String(e.reason), createdAt: String(iso(e.created_at)) })) };
}

/** Active customers for the pickers (by name). */
export async function customerOptions(actor: StaffActor) {
  const rows = await run(actor, sql`select id, full_name, phone from app.customers where organization_id = ${org(actor)} and status = 'active'
    order by lower(full_name) limit 500`);
  return rows.map((r) => ({ id: String(r.id), name: String(r.full_name), phone: str(r.phone) }));
}

// ---------------------------------------------------------------------- credits
export async function creditsOverview(actor: StaffActor) {
  const holders = await run(actor, sql`select * from app.customer_credit_balances where organization_id = ${org(actor)} and last_activity is not null
    order by balance_minor desc, lower(full_name) limit 100`);
  const [tot] = await run(actor, sql`select coalesce(sum(amount_minor), 0)::bigint::text as balance,
      coalesce(sum(amount_minor) filter (where kind = 'topup'), 0)::bigint::text as topups,
      coalesce(sum(amount_minor) filter (where kind in ('goodwill','refund_credit')), 0)::bigint::text as issued,
      coalesce(-sum(amount_minor) filter (where kind = 'use'), 0)::bigint::text as used
    from app.customer_credit_entries where organization_id = ${org(actor)}`);
  return {
    holders: holders.map((h) => ({ customerId: String(h.customer_id), name: String(h.full_name), phone: str(h.phone), balanceMinor: minor(h.balance_minor),
      addedMinor: minor(h.total_added_minor), usedMinor: minor(h.total_used_minor), lastActivity: iso(h.last_activity) })),
    totals: { balance: minor(tot?.balance), topups: minor(tot?.topups), issued: minor(tot?.issued), used: minor(tot?.used) },
  };
}

export async function customerCredit(actor: StaffActor, customerId: string) {
  const [b] = await run(actor, sql`select * from app.customer_credit_balances where customer_id = ${customerId}::uuid and organization_id = ${org(actor)}`);
  if (!b) return null;
  const entries = await run(actor, sql`select e.*, exists (select 1 from app.customer_credit_entries r where r.reverses_id = e.id) as reversed
    from app.customer_credit_entries e where e.customer_id = ${customerId}::uuid order by e.created_at desc limit 200`);
  return { customerId, name: String(b.full_name), phone: str(b.phone), balanceMinor: minor(b.balance_minor),
    entries: entries.map((e) => ({ id: String(e.id), kind: String(e.kind), amountMinor: minor(e.amount_minor), currency: String(e.currency),
      method: str(e.method), reference: str(e.reference), reason: str(e.reason), reversed: Boolean(e.reversed), createdAt: String(iso(e.created_at)) })) };
}
