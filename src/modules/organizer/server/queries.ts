import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { asOrganizer, type OrganizerActor } from "./auth";

/** Organizer read models: RLS returns only this organizer's requests, games and players (PERMISSION_MATRIX note 8). */
type Row = Record<string, unknown>;
const run = (o: OrganizerActor, q: SQL) => asOrganizer(o, async (tx) => (await tx.execute(q)) as unknown as Row[]);
const iso = (v: unknown) => (v == null ? null : new Date(String(v)).toISOString());
const str = (v: unknown) => (v == null ? null : String(v));

export async function organizerResources(o: OrganizerActor) {
  const rows = await run(o, sql`select id, name_en, name_ar from app.facility_resources
    where organization_id = ${o.organization.organizationId}::uuid and status = 'active' order by code`);
  return rows.map((r) => ({ id: String(r.id), nameEn: String(r.name_en), nameAr: String(r.name_ar) }));
}

export async function myRequests(o: OrganizerActor) {
  const rows = await run(o, sql`select q.id, q.title, q.starts_at, q.ends_at, q.capacity, q.status, q.decision_reason, q.game_id,
      r.name_en, r.name_ar from app.game_requests q join app.facility_resources r on r.id = q.resource_id
    where q.organization_id = ${o.organization.organizationId}::uuid and q.organizer_user_id = ${o.userId}::uuid
    order by q.created_at desc limit 50`);
  return rows.map((q) => ({ id: String(q.id), title: String(q.title), start: iso(q.starts_at)!, end: iso(q.ends_at)!,
    capacity: Number(q.capacity), status: String(q.status), reason: str(q.decision_reason), gameId: str(q.game_id),
    resourceEn: String(q.name_en), resourceAr: String(q.name_ar) }));
}

export async function myGames(o: OrganizerActor) {
  const rows = await run(o, sql`select g.id, g.title, g.starts_at, g.ends_at, g.capacity, g.status, r.name_en, r.name_ar,
      (select count(*) from app.game_registrations x where x.game_id = g.id and x.status in ('registered','checked_in'))::int as taken,
      (select count(*) from app.game_registrations x where x.game_id = g.id and x.status = 'waitlisted')::int as waiting
    from app.games g join app.facility_resources r on r.id = g.resource_id
    where g.organization_id = ${o.organization.organizationId}::uuid and g.organizer_user_id = ${o.userId}::uuid
    order by g.starts_at desc limit 100`);
  return rows.map((g) => ({ id: String(g.id), title: String(g.title), start: iso(g.starts_at)!, end: iso(g.ends_at)!,
    capacity: Number(g.capacity), status: String(g.status), resourceEn: String(g.name_en), resourceAr: String(g.name_ar),
    taken: Number(g.taken), waiting: Number(g.waiting) }));
}

export async function myGame(o: OrganizerActor, id: string) {
  const [g] = await run(o, sql`select g.id, g.title, g.starts_at, g.ends_at, g.capacity, g.status, g.format, g.skill_level,
      r.name_en, r.name_ar from app.games g join app.facility_resources r on r.id = g.resource_id
    where g.id = ${id}::uuid and g.organizer_user_id = ${o.userId}::uuid`);
  if (!g) return null;
  // Minimal fields only: name, phone, side, status.
  const regs = await run(o, sql`select id, player_name, phone, side, status from app.game_registrations where game_id = ${id}::uuid
    order by case status when 'waitlisted' then 1 when 'cancelled' then 2 else 0 end, created_at`);
  return { id: String(g.id), title: String(g.title), start: iso(g.starts_at)!, end: iso(g.ends_at)!, capacity: Number(g.capacity),
    status: String(g.status), format: String(g.format), skill: String(g.skill_level), resourceEn: String(g.name_en), resourceAr: String(g.name_ar),
    registrations: regs.map((r) => ({ id: String(r.id), name: String(r.player_name), phone: str(r.phone), side: str(r.side), status: String(r.status) })) };
}

/** Requestable items and this organizer's extras for one game (RLS: own games only). */
export async function myGameExtras(o: OrganizerActor, gameId: string) {
  const [items, extras] = await Promise.all([
    run(o, sql`select id, name_en, name_ar, price_minor, price_on_request, lead_time_hours from app.products
      where organization_id = ${o.organization.organizationId}::uuid and requestable and active order by coalesce(category, ''), lower(name_en)`),
    run(o, sql`select id, item_name, quantity, unit_price_minor, status, decision_note, notes, created_at from app.service_requests
      where game_id = ${gameId}::uuid order by created_at`),
  ]);
  return {
    items: items.map((i) => ({ id: String(i.id), nameEn: String(i.name_en), nameAr: str(i.name_ar), priceMinor: String(i.price_minor),
      onRequest: Boolean(i.price_on_request), leadTimeHours: i.lead_time_hours == null ? null : Number(i.lead_time_hours) })),
    extras: extras.map((x) => ({ id: String(x.id), itemName: String(x.item_name), quantity: Number(x.quantity), unitPriceMinor: str(x.unit_price_minor),
      status: String(x.status), note: str(x.decision_note), notes: str(x.notes) })),
  };
}
