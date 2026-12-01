import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";

/** Service requests (D-061): extras asked for with parties, events, games and bookings, and the requestable catalogue. */
type Row = Record<string, unknown>;
const run = (actor: StaffActor, q: SQL) => asCurrentUser(actor.claims, async (tx) => (await tx.execute(q)) as unknown as Row[]);
const org = (a: StaffActor) => sql`${a.organization.organizationId}::uuid`;
const str = (v: unknown) => (v == null ? null : String(v));
const iso = (v: unknown) => new Date(String(v)).toISOString();

export type TargetKind = "party" | "event" | "game" | "booking";
export interface ServiceRequestRow {
  id: string; kind: TargetKind; targetId: string; targetTitle: string; targetRef: string | null; neededAt: string; pitch: string | null;
  itemName: string; productId: string | null; quantity: number; unitPriceMinor: string | null; notes: string | null; status: string; source: string;
  decisionNote: string | null; requestedBy: string | null; decidedBy: string | null; saleId: string | null; saleNumber: string | null; priceOnRequest: boolean;
}

const requestSelect = sql`
  select r.*, pr.price_on_request, s.number as sale_number, rq.full_name as requested_name, dc.full_name as decided_name,
         coalesce(p.host_name, e.title, g.title, b.contact_name, '—') as target_title,
         coalesce(bp.reference, bg.reference, b.reference) as target_ref,
         coalesce(fp.code, fg.code, fb.code) as pitch
    from app.service_requests r
    left join app.products pr on pr.id = r.product_id left join app.pos_sales s on s.id = r.sale_id
    left join app.profiles rq on rq.id = r.requested_by left join app.profiles dc on dc.id = r.decided_by
    left join app.parties p on p.id = r.party_id left join app.bookings bp on bp.id = p.booking_id left join app.facility_resources fp on fp.id = p.resource_id
    left join app.events e on e.id = r.event_id
    left join app.games g on g.id = r.game_id left join app.bookings bg on bg.id = g.booking_id left join app.facility_resources fg on fg.id = g.resource_id
    left join app.bookings b on b.id = r.booking_id left join app.facility_resources fb on fb.id = b.resource_id`;
const toRow = (r: Row): ServiceRequestRow => ({
  id: String(r.id), kind: (r.party_id ? "party" : r.event_id ? "event" : r.game_id ? "game" : "booking") as TargetKind,
  targetId: String(r.party_id ?? r.event_id ?? r.game_id ?? r.booking_id), targetTitle: String(r.target_title), targetRef: str(r.target_ref),
  neededAt: iso(r.needed_at), pitch: str(r.pitch), itemName: String(r.item_name), productId: str(r.product_id), quantity: Number(r.quantity),
  unitPriceMinor: str(r.unit_price_minor), notes: str(r.notes), status: String(r.status), source: String(r.source), decisionNote: str(r.decision_note),
  requestedBy: str(r.requested_name), decidedBy: str(r.decided_name), saleId: str(r.sale_id), saleNumber: str(r.sale_number), priceOnRequest: Boolean(r.price_on_request),
});

export async function listServiceRequests(actor: StaffActor, f: { view?: "open" | "upcoming" | "all"; target?: { kind: TargetKind; id: string } } = {}) {
  const t = f.target;
  const rows = await run(actor, sql`${requestSelect}
     where r.organization_id = ${org(actor)}
       ${t ? sql`and ${t.kind === "party" ? sql`r.party_id` : t.kind === "event" ? sql`r.event_id` : t.kind === "game" ? sql`r.game_id` : sql`r.booking_id`} = ${t.id}::uuid` : sql``}
       ${f.view === "open" ? sql`and r.status in ('requested','confirmed') and r.needed_at > now() - interval '1 day'`
         : f.view === "upcoming" ? sql`and r.needed_at > now() - interval '1 day'` : sql``}
     order by r.needed_at, r.created_at limit 300`);
  return rows.map(toRow);
}

export async function requestStats(actor: StaffActor) {
  const [r] = await run(actor, sql`
    select count(*) filter (where status = 'requested' and needed_at > now())::int as to_confirm,
           count(*) filter (where status = 'confirmed' and needed_at > now() - interval '1 day')::int as to_deliver,
           count(*) filter (where status in ('requested','confirmed') and (needed_at at time zone 'Asia/Dubai')::date = (now() at time zone 'Asia/Dubai')::date)::int as today,
           count(*) filter (where status in ('confirmed','delivered') and sale_id is null and unit_price_minor > 0)::int as to_charge
      from app.service_requests where organization_id = ${org(actor)}`);
  return { toConfirm: Number(r?.to_confirm ?? 0), toDeliver: Number(r?.to_deliver ?? 0), today: Number(r?.today ?? 0), toCharge: Number(r?.to_charge ?? 0) };
}

export interface CatalogueItem { id: string; kind: string; nameEn: string; nameAr: string | null; category: string | null; priceMinor: string; priceOnRequest: boolean;
  leadTimeHours: number | null; description: string | null; active: boolean; requests30: number }
export async function requestCatalogue(actor: StaffActor, all = false) {
  const rows = await run(actor, sql`
    select p.*, (select count(*) from app.service_requests r where r.product_id = p.id and r.created_at > now() - interval '30 days')::int as n30
      from app.products p where p.organization_id = ${org(actor)} and p.requestable ${all ? sql`` : sql`and p.active`}
     order by p.active desc, coalesce(p.category, ''), lower(p.name_en)`);
  return rows.map((r): CatalogueItem => ({ id: String(r.id), kind: String(r.kind), nameEn: String(r.name_en), nameAr: str(r.name_ar), category: str(r.category),
    priceMinor: String(r.price_minor), priceOnRequest: Boolean(r.price_on_request), leadTimeHours: r.lead_time_hours == null ? null : Number(r.lead_time_hours),
    description: str(r.description), active: Boolean(r.active), requests30: Number(r.n30) }));
}

/** Upcoming parties, events and games (next 60 days) to attach a request to. */
export async function requestTargets(actor: StaffActor) {
  const rows = await run(actor, sql`
    select 'party' as kind, p.id, p.host_name || coalesce(' — ' || p.celebrant_name, '') as title, p.starts_at from app.parties p
     where p.organization_id = ${org(actor)} and p.status = 'confirmed' and p.starts_at between now() - interval '1 hour' and now() + interval '60 days'
    union all
    select 'event', e.id, e.title, e.starts_at from app.events e
     where e.organization_id = ${org(actor)} and e.status in ('draft','published') and e.starts_at between now() - interval '1 hour' and now() + interval '60 days'
    union all
    select 'game', g.id, g.title, g.starts_at from app.games g
     where g.organization_id = ${org(actor)} and g.status in ('open','closed') and g.starts_at between now() - interval '1 hour' and now() + interval '60 days'
    order by 4 limit 200`);
  return rows.map((r) => ({ kind: String(r.kind) as TargetKind, id: String(r.id), title: String(r.title), start: iso(r.starts_at) }));
}

/** Open / total request counts per party, event or game id. */
export async function requestCounts(actor: StaffActor, kind: "party" | "event" | "game", ids: string[]) {
  if (ids.length === 0) return new Map<string, { open: number; total: number }>();
  const col = kind === "party" ? sql`party_id` : kind === "event" ? sql`event_id` : sql`game_id`;
  const rows = await run(actor, sql`
    select ${col} as id, count(*) filter (where status in ('requested','confirmed'))::int as open, count(*) filter (where status <> 'cancelled')::int as total
      from app.service_requests where organization_id = ${org(actor)} and ${col} = any(${`{${ids.join(",")}}`}::uuid[]) group by 1`);
  return new Map(rows.map((r) => [String(r.id), { open: Number(r.open), total: Number(r.total) }]));
}
