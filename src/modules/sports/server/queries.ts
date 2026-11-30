import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";

/**
 * Read models for the Sports & events pages (D-050). Every statement runs under RLS (sports.read); the organization
 * filter keeps queries on the active organization and its indexes.
 */
type Row = Record<string, unknown>;
const run = (actor: StaffActor, q: SQL) => asCurrentUser(actor.claims, async (tx) => (await tx.execute(q)) as unknown as Row[]);
const org = (actor: StaffActor) => sql`${actor.organization.organizationId}::uuid`;
const iso = (v: unknown) => (v == null ? null : new Date(String(v)).toISOString());
const str = (v: unknown) => (v == null ? null : String(v));
const num = (v: unknown) => (v == null ? null : Number(v));

export interface ResourceOption { id: string; nameEn: string; nameAr: string }
export async function resourceOptions(actor: StaffActor): Promise<ResourceOption[]> {
  const rows = await run(actor, sql`select id, name_en, name_ar from app.facility_resources
    where organization_id = ${org(actor)} and status = 'active' order by code`);
  return rows.map((r) => ({ id: String(r.id), nameEn: String(r.name_en), nameAr: String(r.name_ar) }));
}

// --------------------------------------------------------------------- games
export async function listGames(actor: StaffActor, when: "upcoming" | "past") {
  const rows = await run(actor, sql`
    select g.id, g.title, g.format, g.skill_level, g.starts_at, g.ends_at, g.capacity, g.status, g.fee_minor, g.currency,
           r.name_en, r.name_ar,
           count(x.id) filter (where x.status in ('registered','checked_in'))::int as taken,
           count(x.id) filter (where x.status = 'waitlisted')::int as waiting
      from app.games g join app.facility_resources r on r.id = g.resource_id
      left join app.game_registrations x on x.game_id = g.id
     where g.organization_id = ${org(actor)}
       and ${when === "upcoming" ? sql`g.ends_at >= now()` : sql`g.ends_at < now()`}
     group by g.id, r.id
     order by g.starts_at ${when === "upcoming" ? sql`asc` : sql`desc`} limit 100`);
  return rows.map((r) => ({
    id: String(r.id), title: String(r.title), format: String(r.format), skill: String(r.skill_level),
    start: iso(r.starts_at)!, end: iso(r.ends_at)!, capacity: Number(r.capacity), status: String(r.status),
    feeMinor: str(r.fee_minor), currency: String(r.currency), resourceEn: String(r.name_en), resourceAr: String(r.name_ar),
    taken: Number(r.taken), waiting: Number(r.waiting),
  }));
}

export async function getGame(actor: StaffActor, id: string) {
  const [g] = await run(actor, sql`
    select g.*, r.name_en, r.name_ar, b.reference from app.games g
      join app.facility_resources r on r.id = g.resource_id join app.bookings b on b.id = g.booking_id
     where g.id = ${id}::uuid and g.organization_id = ${org(actor)}`);
  if (!g) return null;
  const regs = await run(actor, sql`select id, player_name, phone, side, status, created_at from app.game_registrations
    where game_id = ${id}::uuid order by case status when 'waitlisted' then 1 when 'cancelled' then 2 else 0 end, created_at`);
  return {
    id: String(g.id), title: String(g.title), format: String(g.format), skill: String(g.skill_level), status: String(g.status),
    start: iso(g.starts_at)!, end: iso(g.ends_at)!, capacity: Number(g.capacity), feeMinor: str(g.fee_minor),
    currency: String(g.currency), organizerName: str(g.organizer_name), organizerPhone: str(g.organizer_phone),
    notes: str(g.notes), cancellationReason: str(g.cancellation_reason), bookingId: String(g.booking_id),
    membersOnly: Boolean(g.members_only),
    reference: String(g.reference), resourceEn: String(g.name_en), resourceAr: String(g.name_ar),
    registrations: regs.map((r) => ({
      id: String(r.id), name: String(r.player_name), phone: str(r.phone), side: str(r.side), status: String(r.status),
      createdAt: iso(r.created_at)!,
    })),
  };
}

// --------------------------------------------------------------------- teams
export async function listTeams(actor: StaffActor, includeArchived = false) {
  const rows = await run(actor, sql`
    select t.id, t.name, t.short_name, t.category, t.captain_name, t.captain_phone, t.color, t.status,
           count(m.id) filter (where m.active)::int as members
      from app.teams t left join app.team_members m on m.team_id = t.id
     where t.organization_id = ${org(actor)} ${includeArchived ? sql`` : sql`and t.status = 'active'`}
     group by t.id order by t.status, lower(t.name)`);
  return rows.map((r) => ({
    id: String(r.id), name: String(r.name), shortName: str(r.short_name), category: String(r.category),
    captainName: str(r.captain_name), captainPhone: str(r.captain_phone), color: str(r.color), status: String(r.status),
    members: Number(r.members),
  }));
}

export async function getTeam(actor: StaffActor, id: string) {
  const [t] = await run(actor, sql`select * from app.teams where id = ${id}::uuid and organization_id = ${org(actor)}`);
  if (!t) return null;
  const members = await run(actor, sql`select id, player_name, phone, shirt_number, role, active from app.team_members
    where team_id = ${id}::uuid order by active desc, shirt_number nulls last, player_name`);
  const comps = await run(actor, sql`select c.id, c.name, c.format, c.status from app.competition_teams ct
    join app.competitions c on c.id = ct.competition_id where ct.team_id = ${id}::uuid order by c.created_at desc`);
  return {
    id: String(t.id), name: String(t.name), shortName: str(t.short_name), category: String(t.category),
    captainName: str(t.captain_name), captainPhone: str(t.captain_phone), color: str(t.color), status: String(t.status),
    notes: str(t.notes),
    members: members.map((m) => ({
      id: String(m.id), name: String(m.player_name), phone: str(m.phone), shirt: num(m.shirt_number), role: String(m.role),
      active: Boolean(m.active),
    })),
    competitions: comps.map((c) => ({ id: String(c.id), name: String(c.name), format: String(c.format), status: String(c.status) })),
  };
}

// -------------------------------------------------------------- competitions
export async function listCompetitions(actor: StaffActor, formats: readonly ("league" | "knockout" | "group_knockout")[]) {
  const rows = await run(actor, sql`
    select c.id, c.name, c.format, c.season_label, c.starts_on, c.ends_on, c.status,
           (select count(*) from app.competition_teams ct where ct.competition_id = c.id and ct.status = 'registered')::int as teams,
           (select count(*) from app.matches m where m.competition_id = c.id and not m.is_bye)::int as matches,
           (select count(*) from app.matches m where m.competition_id = c.id and m.status = 'completed' and not m.is_bye)::int as played
      from app.competitions c where c.organization_id = ${org(actor)} and c.format = any(${`{${formats.join(",")}}`}::text[])
     order by case c.status when 'in_progress' then 0 when 'draft' then 1 else 2 end, c.created_at desc limit 100`);
  return rows.map((r) => ({
    id: String(r.id), name: String(r.name), format: String(r.format), season: str(r.season_label), startsOn: str(r.starts_on), endsOn: str(r.ends_on),
    status: String(r.status), teams: Number(r.teams), matches: Number(r.matches), played: Number(r.played),
  }));
}

export interface MatchRow {
  id: string; round: number; matchNo: number; status: string; isBye: boolean;
  homeId: string | null; homeName: string | null; awayId: string | null; awayName: string | null;
  homeScore: number | null; awayScore: number | null; homePen: number | null; awayPen: number | null;
  winnerId: string | null; scheduledAt: string | null; resourceEn: string | null; resourceAr: string | null;
  stage: "league" | "group" | "knockout"; group: string | null;
  events: { id: string; teamId: string; player: string; kind: string; minute: number | null }[];
}

export async function getCompetition(actor: StaffActor, id: string) {
  const [c] = await run(actor, sql`select * from app.competitions where id = ${id}::uuid and organization_id = ${org(actor)}`);
  if (!c) return null;
  const entries = await run(actor, sql`select ct.id, ct.team_id, ct.seed, ct.status, ct.group_label, t.name from app.competition_teams ct
    join app.teams t on t.id = ct.team_id where ct.competition_id = ${id}::uuid order by ct.status, ct.seed nulls last, t.name`);
  const matches = await run(actor, sql`
    select m.*, h.name as home_name, a.name as away_name, r.name_en, r.name_ar from app.matches m
      left join app.teams h on h.id = m.home_team_id left join app.teams a on a.id = m.away_team_id
      left join app.facility_resources r on r.id = m.resource_id
     where m.competition_id = ${id}::uuid order by m.round, m.match_no`);
  const standings = c.format !== "knockout"
    ? await run(actor, sql`select * from app.competition_standings where competition_id = ${id}::uuid
                            order by group_label nulls first, points desc, goal_difference desc, goals_for desc, team_name`)
    : [];
  const events = await run(actor, sql`select e.id, e.match_id, e.team_id, e.player_name, e.kind, e.minute from app.match_events e
    join app.matches m on m.id = e.match_id where m.competition_id = ${id}::uuid and e.removed_at is null
    order by e.minute nulls last, e.created_at`);
  const players = await run(actor, sql`select * from app.competition_player_stats where competition_id = ${id}::uuid
    order by goals desc, assists desc, player_name`);
  const rosters = await run(actor, sql`select m.id, m.team_id, m.player_name, m.shirt_number from app.team_members m
    join app.competition_teams ct on ct.team_id = m.team_id where ct.competition_id = ${id}::uuid and m.active
    order by m.shirt_number nulls last, m.player_name`);
  return {
    id: String(c.id), name: String(c.name), format: String(c.format) as "league" | "knockout" | "group_knockout",
    groupCount: num(c.group_count), advancePerGroup: Number(c.advance_per_group), season: str(c.season_label),
    startsOn: str(c.starts_on), endsOn: str(c.ends_on), status: String(c.status), doubleRound: Boolean(c.double_round),
    pointsWin: Number(c.points_win), pointsDraw: Number(c.points_draw), pointsLoss: Number(c.points_loss),
    matchMinutes: Number(c.match_minutes), maxTeams: Number(c.max_teams), entryFeeMinor: str(c.entry_fee_minor),
    currency: String(c.currency), notes: str(c.notes),
    entries: entries.map((e) => ({ id: String(e.id), teamId: String(e.team_id), name: String(e.name), seed: num(e.seed), status: String(e.status), group: str(e.group_label) })),
    matches: matches.map((m): MatchRow => ({
      id: String(m.id), round: Number(m.round), matchNo: Number(m.match_no), status: String(m.status), isBye: Boolean(m.is_bye),
      homeId: str(m.home_team_id), homeName: str(m.home_name), awayId: str(m.away_team_id), awayName: str(m.away_name),
      homeScore: num(m.home_score), awayScore: num(m.away_score), homePen: num(m.home_penalties), awayPen: num(m.away_penalties),
      winnerId: str(m.winner_team_id), scheduledAt: iso(m.scheduled_at), resourceEn: str(m.name_en), resourceAr: str(m.name_ar),
      stage: String(m.stage) as MatchRow["stage"], group: str(m.group_label),
      events: events.filter((e) => String(e.match_id) === String(m.id)).map((e) => ({
        id: String(e.id), teamId: String(e.team_id), player: String(e.player_name), kind: String(e.kind), minute: num(e.minute) })),
    })),
    standings: standings.map((s) => ({
      teamId: String(s.team_id), name: String(s.team_name), played: Number(s.played), won: Number(s.won), drawn: Number(s.drawn),
      lost: Number(s.lost), gf: Number(s.goals_for), ga: Number(s.goals_against), gd: Number(s.goal_difference), points: Number(s.points),
      group: str(s.group_label),
    })),
    players: players.map((p) => ({ key: String(p.player_key), name: String(p.player_name), team: String(p.team_name),
      goals: Number(p.goals), assists: Number(p.assists), yellow: Number(p.yellow_cards), red: Number(p.red_cards) })),
    rosters: rosters.map((r) => ({ id: String(r.id), teamId: String(r.team_id), name: String(r.player_name), shirt: num(r.shirt_number) })),
  };
}

// -------------------------------------------------------------------- events
export async function listEvents(actor: StaffActor, when: "upcoming" | "past") {
  const rows = await run(actor, sql`
    select e.id, e.title, e.kind, e.starts_at, e.ends_at, e.capacity, e.is_ticketed, e.status,
           (select count(*) from app.event_tickets t where t.event_id = e.id and t.status <> 'void')::int as tickets,
           (select count(*) from app.event_tickets t where t.event_id = e.id and t.status = 'checked_in')::int as checked_in
      from app.events e where e.organization_id = ${org(actor)}
       and ${when === "upcoming" ? sql`e.ends_at >= now()` : sql`e.ends_at < now()`}
     order by e.starts_at ${when === "upcoming" ? sql`asc` : sql`desc`} limit 100`);
  return rows.map((r) => ({
    id: String(r.id), title: String(r.title), kind: String(r.kind), start: iso(r.starts_at)!, end: iso(r.ends_at)!,
    capacity: num(r.capacity), ticketed: Boolean(r.is_ticketed), status: String(r.status), tickets: Number(r.tickets),
    checkedIn: Number(r.checked_in),
  }));
}

export async function getEvent(actor: StaffActor, id: string) {
  const [e] = await run(actor, sql`select * from app.events where id = ${id}::uuid and organization_id = ${org(actor)}`);
  if (!e) return null;
  const resources = await run(actor, sql`select er.id, r.name_en, r.name_ar, b.reference, b.status from app.event_resources er
    join app.facility_resources r on r.id = er.resource_id join app.bookings b on b.id = er.booking_id
    where er.event_id = ${id}::uuid order by er.created_at`);
  const types = await run(actor, sql`select tt.id, tt.name, tt.price_minor, tt.currency, tt.quantity, tt.active,
      (select count(*) from app.event_tickets t where t.ticket_type_id = tt.id and t.status <> 'void')::int as issued
    from app.event_ticket_types tt where tt.event_id = ${id}::uuid order by tt.created_at`);
  const tickets = await run(actor, sql`select t.id, t.code, t.holder_name, t.holder_phone, t.status, t.payment_status, t.issued_at,
      t.checked_in_at, tt.name as type_name from app.event_tickets t join app.event_ticket_types tt on tt.id = t.ticket_type_id
    where t.event_id = ${id}::uuid order by t.issued_at desc limit 500`);
  return {
    id: String(e.id), title: String(e.title), kind: String(e.kind), description: str(e.description), start: iso(e.starts_at)!,
    end: iso(e.ends_at)!, capacity: num(e.capacity), ticketed: Boolean(e.is_ticketed), status: String(e.status),
    organizerName: str(e.organizer_name), organizerPhone: str(e.organizer_phone), cancellationReason: str(e.cancellation_reason),
    resources: resources.map((r) => ({ id: String(r.id), nameEn: String(r.name_en), nameAr: String(r.name_ar), reference: String(r.reference), status: String(r.status) })),
    types: types.map((t) => ({ id: String(t.id), name: String(t.name), priceMinor: String(t.price_minor), currency: String(t.currency), quantity: Number(t.quantity), active: Boolean(t.active), issued: Number(t.issued) })),
    tickets: tickets.map((t) => ({
      id: String(t.id), code: String(t.code), holder: String(t.holder_name), phone: str(t.holder_phone), status: String(t.status),
      payment: String(t.payment_status), issuedAt: iso(t.issued_at)!, checkedInAt: iso(t.checked_in_at), type: String(t.type_name),
    })),
  };
}

export async function ticketingOverview(actor: StaffActor) {
  const events = await run(actor, sql`
    select e.id, e.title, e.starts_at, e.ends_at, e.status, e.capacity,
           count(t.id) filter (where t.status <> 'void')::int as issued,
           count(t.id) filter (where t.status = 'checked_in')::int as checked_in,
           count(t.id) filter (where t.status <> 'void' and t.payment_status = 'not_collected')::int as unpaid
      from app.events e left join app.event_tickets t on t.event_id = e.id
     where e.organization_id = ${org(actor)} and e.is_ticketed and e.status = 'published' and e.ends_at >= now() - interval '1 day'
     group by e.id order by e.starts_at limit 50`);
  const recent = await run(actor, sql`select t.code, t.holder_name, t.status, t.checked_in_at, e.title from app.event_tickets t
    join app.events e on e.id = t.event_id where t.organization_id = ${org(actor)} and t.status = 'checked_in'
    order by t.checked_in_at desc limit 20`);
  return {
    events: events.map((e) => ({ id: String(e.id), title: String(e.title), start: iso(e.starts_at)!, end: iso(e.ends_at)!,
      capacity: num(e.capacity), issued: Number(e.issued), checkedIn: Number(e.checked_in), unpaid: Number(e.unpaid) })),
    recent: recent.map((r) => ({ code: String(r.code), holder: String(r.holder_name), at: iso(r.checked_in_at)!, event: String(r.title) })),
  };
}

// ------------------------------------------------------------------- parties
export async function listPackages(actor: StaffActor) {
  const rows = await run(actor, sql`select * from app.party_packages where organization_id = ${org(actor)} order by active desc, name_en`);
  return rows.map((p) => ({
    id: String(p.id), nameEn: String(p.name_en), nameAr: str(p.name_ar), duration: Number(p.duration_minutes),
    maxGuests: Number(p.max_guests), inclusions: str(p.inclusions), priceMinor: str(p.price_minor), currency: String(p.currency),
    active: Boolean(p.active),
  }));
}

export async function listParties(actor: StaffActor, when: "upcoming" | "past") {
  const rows = await run(actor, sql`
    select p.*, r.name_en, r.name_ar, pk.name_en as pkg_en, pk.name_ar as pkg_ar, b.reference
      from app.parties p join app.facility_resources r on r.id = p.resource_id join app.bookings b on b.id = p.booking_id
      left join app.party_packages pk on pk.id = p.package_id
     where p.organization_id = ${org(actor)} and ${when === "upcoming" ? sql`p.ends_at >= now()` : sql`p.ends_at < now()`}
     order by p.starts_at ${when === "upcoming" ? sql`asc` : sql`desc`} limit 100`);
  return rows.map((p) => ({
    id: String(p.id), start: iso(p.starts_at)!, end: iso(p.ends_at)!, host: String(p.host_name), phone: str(p.host_phone),
    celebrant: str(p.celebrant_name), age: num(p.celebrant_age), guests: Number(p.guests_expected), status: String(p.status),
    notes: str(p.notes), reference: String(p.reference), resourceEn: String(p.name_en), resourceAr: String(p.name_ar),
    packageEn: str(p.pkg_en), packageAr: str(p.pkg_ar), cancellationReason: str(p.cancellation_reason),
  }));
}

export async function getTicket(actor: StaffActor, id: string) {
  const [t] = await run(actor, sql`select t.id, t.code, t.holder_name, t.status, t.payment_status, tt.name as type_name,
      tt.price_minor, tt.currency, e.id as event_id, e.title, e.starts_at, e.ends_at
    from app.event_tickets t join app.event_ticket_types tt on tt.id = t.ticket_type_id join app.events e on e.id = t.event_id
    where t.id = ${id}::uuid and t.organization_id = ${org(actor)}`);
  if (!t) return null;
  return { id: String(t.id), code: String(t.code), holder: String(t.holder_name), status: String(t.status),
    payment: String(t.payment_status), type: String(t.type_name), priceMinor: String(t.price_minor), currency: String(t.currency),
    eventId: String(t.event_id), title: String(t.title), start: iso(t.starts_at)!, end: iso(t.ends_at)! };
}

export async function pendingGameRequests(actor: StaffActor) {
  const rows = await run(actor, sql`select q.*, r.name_en, r.name_ar, nullif(p.full_name, '') as organizer
      from app.game_requests q join app.facility_resources r on r.id = q.resource_id
      join app.profiles p on p.id = q.organizer_user_id
     where q.organization_id = ${org(actor)} and q.status = 'pending' order by q.starts_at limit 50`);
  return rows.map((q) => ({ id: String(q.id), title: String(q.title), organizer: str(q.organizer), start: iso(q.starts_at)!,
    end: iso(q.ends_at)!, capacity: Number(q.capacity), resourceEn: String(q.name_en), resourceAr: String(q.name_ar),
    format: String(q.format), feeMinor: str(q.fee_minor), notes: str(q.notes) }));
}

/** Game organizers of this organization (needs staff.read: uses the audited staff directory function). */
export async function listOrganizers(actor: StaffActor) {
  const rows = await run(actor, sql`select * from app.staff_directory(${org(actor)}) where role_key = 'organizer'`);
  return rows.map((r) => ({ id: String(r.member_id), name: str(r.full_name), email: String(r.email), status: String(r.status) }));
}
