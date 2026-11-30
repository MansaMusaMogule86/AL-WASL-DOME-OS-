import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";

/** Customers & memberships read models (D-052). RLS: customers.read. History is matched by phone across modules. */
type Row = Record<string, unknown>;
const run = (actor: StaffActor, q: SQL) => asCurrentUser(actor.claims, async (tx) => (await tx.execute(q)) as unknown as Row[]);
const org = (a: StaffActor) => sql`${a.organization.organizationId}::uuid`;
const iso = (v: unknown) => (v == null ? null : new Date(String(v)).toISOString());
const str = (v: unknown) => (v == null ? null : String(v));

export async function searchCustomers(actor: StaffActor, term: string) {
  const t = term.trim().slice(0, 60);
  const like = `%${t.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const digits = t.replace(/[^0-9]/g, "");
  const rows = await run(actor, sql`
    select c.id, c.full_name, c.phone, c.email, c.status,
           (select pl.name_en from app.memberships m join app.membership_plans pl on pl.id = m.plan_id
             where m.customer_id = c.id and m.status = 'active' and app_private.dubai_today() between m.starts_on and m.ends_on limit 1) as plan
      from app.customers c
     where c.organization_id = ${org(actor)}
       ${t ? sql`and (c.full_name ilike ${like} or c.email ilike ${like} ${digits.length >= 3 ? sql`or c.phone like ${`%${digits}%`}` : sql``})` : sql``}
     order by c.status, lower(c.full_name) limit 100`);
  return rows.map((r) => ({ id: String(r.id), name: String(r.full_name), phone: str(r.phone), email: str(r.email),
    status: String(r.status), plan: str(r.plan) }));
}

export async function getCustomer(actor: StaffActor, id: string) {
  const [c] = await run(actor, sql`select * from app.customers where id = ${id}::uuid and organization_id = ${org(actor)}`);
  if (!c) return null;
  const memberships = await run(actor, sql`
    select m.*, pl.name_en, pl.name_ar, pl.color, b.free_hours_left, b.guest_passes_left
      from app.memberships m join app.membership_plans pl on pl.id = m.plan_id
      left join lateral app.membership_balance(m.id) b on true
     where m.customer_id = ${id}::uuid order by m.starts_on desc`);
  const cards = await run(actor, sql`select k.* from app.membership_cards k join app.memberships m on m.id = k.membership_id
    where m.customer_id = ${id}::uuid order by k.issued_at desc`);
  const usage = await run(actor, sql`select u.* from app.membership_usage u join app.memberships m on m.id = u.membership_id
    where m.customer_id = ${id}::uuid order by u.created_at desc limit 50`);
  const phone = str(c.phone);
  // History by phone number (bookings, games, parties, tickets carry name + phone until they link customer ids).
  const history = phone ? await run(actor, sql`
    select * from (
      select 'booking' as kind, b.reference as label, lower(b.period) as at, b.status, b.id::text as ref_id
        from app.bookings b where b.organization_id = ${org(actor)} and b.contact_phone = ${phone}
      union all
      select 'game', g.title, g.starts_at, r.status, g.id::text from app.game_registrations r join app.games g on g.id = r.game_id
        where r.organization_id = ${org(actor)} and r.phone = ${phone}
      union all
      select 'party', coalesce(p.celebrant_name, p.host_name), p.starts_at, p.status, p.id::text
        from app.parties p where p.organization_id = ${org(actor)} and p.host_phone = ${phone}
      union all
      select 'ticket', e.title, e.starts_at, t.status, e.id::text from app.event_tickets t join app.events e on e.id = t.event_id
        where t.organization_id = ${org(actor)} and t.holder_phone = ${phone}
    ) h order by at desc limit 100`) : [];
  return {
    id: String(c.id), name: String(c.full_name), phone, email: str(c.email), dob: str(c.date_of_birth), notes: str(c.notes),
    consent: Boolean(c.marketing_consent), status: String(c.status), createdAt: iso(c.created_at)!,
    memberships: memberships.map((m) => ({
      id: String(m.id), planEn: String(m.name_en), planAr: str(m.name_ar), color: str(m.color), cardNumber: String(m.card_number),
      startsOn: String(m.starts_on), endsOn: String(m.ends_on), status: String(m.status), cancelReason: str(m.cancel_reason),
      hoursLeft: Number(m.free_hours_left ?? 0), guestsLeft: Number(m.guest_passes_left ?? 0),
    })),
    cards: cards.map((k) => ({ id: String(k.id), membershipId: String(k.membership_id), uid: String(k.card_uid), status: String(k.status),
      reason: str(k.blocked_reason), issuedAt: iso(k.issued_at)! })),
    usage: usage.map((u) => ({ id: String(u.id), membershipId: String(u.membership_id), kind: String(u.kind), quantity: Number(u.quantity),
      usedOn: String(u.used_on), note: str(u.note), voided: u.voided_at != null })),
    history: history.map((h) => ({ kind: String(h.kind), label: String(h.label), at: iso(h.at)!, status: String(h.status), refId: String(h.ref_id) })),
  };
}

export async function listPlans(actor: StaffActor) {
  const rows = await run(actor, sql`select p.*,
      (select count(*) from app.memberships m where m.plan_id = p.id and m.status = 'active'
         and app_private.dubai_today() between m.starts_on and m.ends_on)::int as members
    from app.membership_plans p where p.organization_id = ${org(actor)} order by p.active desc, p.name_en`);
  return rows.map((p) => ({
    id: String(p.id), nameEn: String(p.name_en), nameAr: str(p.name_ar), period: String(p.billing_period), priceMinor: str(p.price_minor),
    currency: String(p.currency), windowDays: Number(p.booking_window_days), hours: Number(p.free_hours_per_month),
    guests: Number(p.guest_passes_per_month), memberGames: Boolean(p.member_only_games), partyPriority: Boolean(p.party_priority),
    perksNote: str(p.perks_note), color: str(p.color), active: Boolean(p.active), members: Number(p.members),
  }));
}

export async function lookupCard(actor: StaffActor, code: string) {
  const rows = await run(actor, sql`select * from app.lookup_member_card(${org(actor)}, ${code})`);
  const r = rows[0];
  if (!r) return null;
  return { membershipId: String(r.membership_id), customerId: String(r.customer_id), name: String(r.full_name), phone: str(r.phone),
    planEn: String(r.plan_name_en), planAr: str(r.plan_name_ar), color: str(r.plan_color), startsOn: String(r.starts_on),
    endsOn: String(r.ends_on), status: String(r.status), valid: Boolean(r.valid), via: String(r.via),
    hoursLeft: Number(r.free_hours_left ?? 0), guestsLeft: Number(r.guest_passes_left ?? 0) };
}

export async function getMembershipCard(actor: StaffActor, id: string) {
  const [m] = await run(actor, sql`select m.id, m.card_number, m.starts_on, m.ends_on, m.status, c.full_name, c.id as customer_id,
      pl.name_en, pl.name_ar, pl.color from app.memberships m join app.customers c on c.id = m.customer_id
      join app.membership_plans pl on pl.id = m.plan_id where m.id = ${id}::uuid and m.organization_id = ${org(actor)}`);
  if (!m) return null;
  return { id: String(m.id), cardNumber: String(m.card_number), startsOn: String(m.starts_on), endsOn: String(m.ends_on),
    status: String(m.status), name: String(m.full_name), customerId: String(m.customer_id), planEn: String(m.name_en),
    planAr: str(m.name_ar), color: str(m.color) };
}
