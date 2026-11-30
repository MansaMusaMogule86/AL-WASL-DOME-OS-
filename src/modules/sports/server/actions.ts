"use server";

import { sql, type SQL } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { asCurrentUser, authorize, type StaffActor } from "@/lib/auth/actor";
import { parseBusinessDate, zonedTimeToInstant } from "@/lib/dates";
import { parseMajor } from "@/lib/money";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { localeField } from "@/modules/authentication/schemas";
import { errorKey } from "@/modules/bookings/errors";

/**
 * One server action for every Sports & events form (D-050). Each `op` has its own Zod schema and calls one SQL function
 * (or a single RLS-checked INSERT/UPDATE for reference data). Permissions are enforced again in SQL; the action only
 * returns translation keys (`?ok=` / `?error=`), never database text.
 */
const uuid = z.uuid();
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const optText = (max: number) => z.string().trim().max(max).transform((v) => (v === "" ? null : v));
const phone = z.string().trim().transform((v) => v.replace(/[\s-]/g, "")).pipe(z.union([z.literal(""), z.string().regex(/^\+[1-9][0-9]{6,14}$/)]))
  .transform((v) => (v === "" ? null : v));
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const date = z.string().refine((v) => { try { parseBusinessDate(v); return true; } catch { return false; } });
const reason = text(3, 500);
/** Reason for transitions that only sometimes need one (SQL enforces when it is mandatory); absent field = none. */
const optReason = z.preprocess((v) => v ?? "", optText(500));
const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
const optInt = (min: number, max: number) =>
  z.string().trim().transform((v) => (v === "" ? null : Number(v))).pipe(z.number().int().min(min).max(max).nullable());
/** AED amount typed by staff ("35" / "35.50") → fils as a string (bigint-safe); empty = not set. */
const optMoney = z.string().trim().transform((v, ctx) => {
  if (v === "") return null;
  try { return parseMajor(v, "AED").amountMinor.toString(); } catch { ctx.addIssue({ code: "custom", message: "money" }); return z.NEVER; }
});
const instant = (d: string, t: string) => zonedTimeToInstant(parseBusinessDate(d), t).toISOString();
const checkbox = z.preprocess((v) => v === "on" || v === "1", z.boolean());

const SAFE_BACK = /^app\/(games|teams|leagues|tournaments|events|ticketing|parties|competitions)(\/[0-9a-f-]{36})?$/;

type Ctx = { actor: StaffActor; orgId: string };
type Row = Record<string, unknown> | undefined;
type Op = { schema: z.ZodType; run: (ctx: Ctx, d: unknown) => SQL; ok: string; to?: (row: Row, d: unknown) => string };
/** Typed op definition: `run`/`to` receive the parsed schema output. */
const op = <S extends z.ZodType>(o: { schema: S; run: (c: Ctx, d: z.output<S>) => SQL; ok: string; to?: (r: Row, d: z.output<S>) => string }): Op =>
  o as unknown as Op;

const OPS: Record<string, Op> = {
  // ---------------------------------------------------------------- games
  "game.create": op({
    schema: z.object({ resourceId: uuid, date, startTime: hhmm, endTime: hhmm, title: text(2, 120),
      format: z.enum(["5v5", "6v6", "7v7", "9v9", "other"]), skill: z.enum(["open", "beginner", "intermediate", "advanced"]),
      capacity: int(2, 40), fee: optMoney, organizerName: optText(120), organizerPhone: phone, notes: optText(2000),
      membersOnly: checkbox })
      .refine((d) => d.endTime > d.startTime),
    run: (_c, d) => sql`select g.id from (select app.create_game(${d.resourceId}::uuid, ${instant(d.date, d.startTime)}::timestamptz,
      ${instant(d.date, d.endTime)}::timestamptz, ${d.title}, ${d.format}, ${d.skill}, ${d.capacity}, ${d.fee}::bigint,
      ${d.organizerName}, ${d.organizerPhone}, ${d.notes}) as id) g
      cross join lateral (select app.set_game_members_only(g.id, ${d.membersOnly})) s`,
    ok: "gameCreated", to: (r) => `app/games/${String(r?.id)}`,
  }),
  "game.register": op({
    schema: z.object({ gameId: uuid, name: text(2, 120), phone }),
    run: (_c, d) => sql`select app.register_game_player(${d.gameId}::uuid, ${d.name}, ${d.phone}) as status`,
    ok: "playerAdded", to: (_r, d) => `app/games/${d.gameId}`,
  }),
  "game.registration": op({
    schema: z.object({ gameId: uuid, registrationId: uuid, to: z.enum(["cancelled", "checked_in", "no_show", "registered", "side"]),
      side: z.enum(["", "A", "B"]).optional() }),
    run: (_c, d) => sql`select app.set_game_registration(${d.registrationId}::uuid, ${d.to}, ${d.side || null})`,
    ok: "saved", to: (_r, d) => `app/games/${d.gameId}`,
  }),
  "game.membersOnly": op({
    schema: z.object({ gameId: uuid, membersOnly: z.enum(["0", "1"]) }),
    run: (_c, d) => sql`select app.set_game_members_only(${d.gameId}::uuid, ${d.membersOnly === "1"})`,
    ok: "saved", to: (_r, d) => `app/games/${d.gameId}`,
  }),
  "game.transition": op({
    schema: z.object({ gameId: uuid, to: z.enum(["open", "closed", "cancelled", "completed"]), reason: optReason }),
    run: (_c, d) => sql`select app.transition_game(${d.gameId}::uuid, ${d.to}, ${d.reason})`,
    ok: "saved", to: (_r, d) => `app/games/${d.gameId}`,
  }),
  // ---------------------------------------------------------------- teams
  "team.create": op({
    schema: z.object({ name: text(2, 80), shortName: optText(12),
      category: z.enum(["community", "corporate", "academy", "internal", "other"]),
      captainName: optText(120), captainPhone: phone,
      color: z.string().regex(/^(#[0-9A-Fa-f]{6})?$/).transform((v) => v || null) }),
    run: (c, d) => sql`insert into app.teams (organization_id, name, short_name, category, captain_name, captain_phone, color, created_by)
      values (${c.orgId}::uuid, ${d.name}, ${d.shortName}, ${d.category}, ${d.captainName}, ${d.captainPhone}, ${d.color},
              ${c.actor.userId}::uuid) returning id`,
    ok: "teamCreated", to: (r) => `app/teams/${String(r?.id)}`,
  }),
  "team.status": op({
    schema: z.object({ teamId: uuid, status: z.enum(["active", "archived"]) }),
    run: (c, d) => sql`update app.teams set status = ${d.status} where id = ${d.teamId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: (_r, d) => `app/teams/${d.teamId}`,
  }),
  "member.add": op({
    schema: z.object({ teamId: uuid, playerName: text(2, 120), phone, shirt: optInt(0, 99),
      role: z.enum(["captain", "player", "coach", "manager"]) }),
    run: (c, d) => sql`insert into app.team_members (organization_id, team_id, player_name, phone, shirt_number, role)
      values (${c.orgId}::uuid, ${d.teamId}::uuid, ${d.playerName}, ${d.phone}, ${d.shirt}, ${d.role}) returning id`,
    ok: "memberAdded", to: (_r, d) => `app/teams/${d.teamId}`,
  }),
  "member.active": op({
    schema: z.object({ teamId: uuid, memberId: uuid, active: z.enum(["0", "1"]) }),
    run: (c, d) => sql`update app.team_members set active = ${d.active === "1"}
      where id = ${d.memberId}::uuid and team_id = ${d.teamId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: (_r, d) => `app/teams/${d.teamId}`,
  }),
  // --------------------------------------------------------- competitions
  "competition.create": op({
    schema: z.object({ name: text(2, 120), format: z.enum(["league", "knockout", "group_knockout"]), season: optText(40),
      groupCount: z.preprocess((v) => v ?? "", optInt(2, 8)), advancePerGroup: z.preprocess((v) => v ?? "2", int(1, 2)),
      startsOn: z.union([z.literal(""), date]).transform((v) => v || null),
      endsOn: z.union([z.literal(""), date]).transform((v) => v || null),
      doubleRound: checkbox, pointsWin: int(0, 10), pointsDraw: int(0, 10), pointsLoss: int(0, 10),
      matchMinutes: int(30, 180), maxTeams: int(2, 64), entryFee: optMoney })
      .refine((d) => (d.format === "group_knockout") === (d.groupCount !== null)),
    run: (c, d) => sql`insert into app.competitions (organization_id, name, format, season_label, starts_on, ends_on, double_round,
      points_win, points_draw, points_loss, match_minutes, max_teams, entry_fee_minor, group_count, advance_per_group, created_by)
      values (${c.orgId}::uuid, ${d.name}, ${d.format}, ${d.season}, ${d.startsOn}::date, ${d.endsOn}::date, ${d.doubleRound},
              ${d.pointsWin}, ${d.pointsDraw}, ${d.pointsLoss}, ${d.matchMinutes}, ${d.maxTeams}, ${d.entryFee}::bigint,
              ${d.groupCount}, ${d.advancePerGroup}, ${c.actor.userId}::uuid) returning id`,
    ok: "competitionCreated", to: (r) => `app/competitions/${String(r?.id)}`,
  }),
  "competition.addTeam": op({
    schema: z.object({ competitionId: uuid, teamId: uuid, seed: optInt(1, 64) }),
    run: (c, d) => sql`insert into app.competition_teams (organization_id, competition_id, team_id, seed)
      values (${c.orgId}::uuid, ${d.competitionId}::uuid, ${d.teamId}::uuid, ${d.seed}) returning id`,
    ok: "teamEntered", to: (_r, d) => `app/competitions/${d.competitionId}`,
  }),
  "competition.withdraw": op({
    schema: z.object({ competitionId: uuid, entryId: uuid }),
    run: (c, d) => sql`update app.competition_teams set status = 'withdrawn'
      where id = ${d.entryId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: (_r, d) => `app/competitions/${d.competitionId}`,
  }),
  "competition.generate": op({
    schema: z.object({ competitionId: uuid }),
    run: (_c, d) => sql`select app.generate_fixtures(${d.competitionId}::uuid) as n`,
    ok: "fixturesGenerated", to: (_r, d) => `app/competitions/${d.competitionId}`,
  }),
  "competition.cancel": op({
    schema: z.object({ competitionId: uuid, reason }),
    run: (_c, d) => sql`select app.cancel_competition(${d.competitionId}::uuid, ${d.reason})`,
    ok: "saved", to: (_r, d) => `app/competitions/${d.competitionId}`,
  }),
  "competition.advance": op({
    schema: z.object({ competitionId: uuid }),
    run: (_c, d) => sql`select app.advance_to_knockout(${d.competitionId}::uuid) as n`,
    ok: "knockoutCreated", to: (_r, d) => `app/competitions/${d.competitionId}`,
  }),
  "match.event": op({
    schema: z.object({ competitionId: uuid, matchId: uuid, teamId: uuid,
      memberId: z.union([z.literal(""), uuid]).transform((v) => v || null), playerName: optText(120),
      kind: z.enum(["goal", "own_goal", "assist", "yellow", "red"]), minute: optInt(0, 130) })
      .refine((d) => d.memberId !== null || d.playerName !== null),
    run: (c, d) => sql`insert into app.match_events (organization_id, match_id, team_id, member_id, player_name, kind, minute, created_by)
      values (${c.orgId}::uuid, ${d.matchId}::uuid, ${d.teamId}::uuid, ${d.memberId}::uuid, ${d.playerName ?? "—"}, ${d.kind},
              ${d.minute}, ${c.actor.userId}::uuid) returning id`,
    ok: "eventRecorded", to: (_r, d) => `app/competitions/${d.competitionId}`,
  }),
  "match.eventRemove": op({
    schema: z.object({ competitionId: uuid, eventId: uuid }),
    run: (c, d) => sql`update app.match_events set removed_at = now()
      where id = ${d.eventId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: (_r, d) => `app/competitions/${d.competitionId}`,
  }),
  "request.decide": op({
    schema: z.object({ requestId: uuid, approve: z.enum(["1", "0"]), reason: optReason }),
    run: (_c, d) => sql`select app.decide_game_request(${d.requestId}::uuid, ${d.approve === "1"}, ${d.reason}) as id`,
    ok: "requestDecided", to: (r, d) => (d.approve === "1" && r?.id ? `app/games/${String(r.id)}` : "app/games"),
  }),
  "match.schedule": op({
    schema: z.object({ competitionId: uuid, matchId: uuid, resourceId: uuid, date, startTime: hhmm }),
    run: (_c, d) => sql`select app.schedule_match(${d.matchId}::uuid, ${d.resourceId}::uuid, ${instant(d.date, d.startTime)}::timestamptz)`,
    ok: "matchScheduled", to: (_r, d) => `app/competitions/${d.competitionId}`,
  }),
  "match.result": op({
    schema: z.object({ competitionId: uuid, matchId: uuid, home: int(0, 99), away: int(0, 99), homePen: optInt(0, 99), awayPen: optInt(0, 99) }),
    run: (_c, d) => sql`select app.record_match_result(${d.matchId}::uuid, ${d.home}::smallint, ${d.away}::smallint,
      ${d.homePen}::smallint, ${d.awayPen}::smallint)`,
    ok: "resultSaved", to: (_r, d) => `app/competitions/${d.competitionId}`,
  }),
  // --------------------------------------------------------------- events
  "event.create": op({
    schema: z.object({ title: text(2, 120), kind: z.enum(["community", "corporate", "tournament_day", "screening", "camp_day", "other"]),
      description: optText(4000), date, startTime: hhmm, endDate: z.union([z.literal(""), date]), endTime: hhmm,
      capacity: optInt(1, 10000), ticketed: checkbox, organizerName: optText(120), organizerPhone: phone }),
    run: (c, d) => sql`insert into app.events (organization_id, title, kind, description, starts_at, ends_at, capacity, is_ticketed,
      organizer_name, organizer_phone, created_by)
      values (${c.orgId}::uuid, ${d.title}, ${d.kind}, ${d.description}, ${instant(d.date, d.startTime)}::timestamptz,
              ${instant(d.endDate || d.date, d.endTime)}::timestamptz, ${d.capacity}, ${d.ticketed}, ${d.organizerName},
              ${d.organizerPhone}, ${c.actor.userId}::uuid) returning id`,
    ok: "eventCreated", to: (r) => `app/events/${String(r?.id)}`,
  }),
  "event.transition": op({
    schema: z.object({ eventId: uuid, to: z.enum(["published", "draft", "cancelled", "completed"]), reason: optReason }),
    run: (_c, d) => sql`select app.transition_event(${d.eventId}::uuid, ${d.to}, ${d.reason})`,
    ok: "saved", to: (_r, d) => `app/events/${d.eventId}`,
  }),
  "event.addResource": op({
    schema: z.object({ eventId: uuid, resourceId: uuid }),
    run: (_c, d) => sql`select app.add_event_resource(${d.eventId}::uuid, ${d.resourceId}::uuid)`,
    ok: "resourceBooked", to: (_r, d) => `app/events/${d.eventId}`,
  }),
  "event.removeResource": op({
    schema: z.object({ eventId: uuid, eventResourceId: uuid, reason }),
    run: (_c, d) => sql`select app.remove_event_resource(${d.eventResourceId}::uuid, ${d.reason})`,
    ok: "saved", to: (_r, d) => `app/events/${d.eventId}`,
  }),
  "ticketType.create": op({
    schema: z.object({ eventId: uuid, name: text(2, 80), price: optMoney, quantity: int(1, 10000) }),
    run: (c, d) => sql`insert into app.event_ticket_types (organization_id, event_id, name, price_minor, quantity)
      values (${c.orgId}::uuid, ${d.eventId}::uuid, ${d.name}, ${d.price ?? "0"}::bigint, ${d.quantity}) returning id`,
    ok: "ticketTypeAdded", to: (_r, d) => `app/events/${d.eventId}`,
  }),
  "tickets.issue": op({
    schema: z.object({ eventId: uuid, ticketTypeId: uuid, count: int(1, 20), holderName: text(2, 120), holderPhone: phone }),
    run: (_c, d) => sql`select string_agg(code, ',') as codes from app.issue_event_tickets(${d.ticketTypeId}::uuid, ${d.count},
      ${d.holderName}, ${d.holderPhone}) as code`,
    ok: "ticketsIssued", to: (r, d) => `app/events/${d.eventId}?codes=${encodeURIComponent(String(r?.codes ?? ""))}`,
  }),
  "ticket.checkin": op({
    schema: z.object({ code: z.string().trim().toUpperCase().regex(/^TK-[A-Z0-9]{8}$/) }),
    run: (c, d) => sql`select app.check_in_ticket(${c.orgId}::uuid, ${d.code}) as id`,
    ok: "checkedIn", to: () => "app/ticketing",
  }),
  "ticket.void": op({
    schema: z.object({ eventId: uuid, ticketId: uuid, reason }),
    run: (_c, d) => sql`select app.void_ticket(${d.ticketId}::uuid, ${d.reason})`,
    ok: "saved", to: (_r, d) => `app/events/${d.eventId}`,
  }),
  // -------------------------------------------------------------- parties
  "package.create": op({
    schema: z.object({ nameEn: text(2, 80), nameAr: optText(80), duration: int(60, 480).refine((n) => n % 30 === 0),
      maxGuests: int(1, 500), inclusions: optText(2000), price: optMoney }),
    run: (c, d) => sql`insert into app.party_packages (organization_id, name_en, name_ar, duration_minutes, max_guests, inclusions, price_minor)
      values (${c.orgId}::uuid, ${d.nameEn}, ${d.nameAr}, ${d.duration}, ${d.maxGuests}, ${d.inclusions}, ${d.price}::bigint) returning id`,
    ok: "packageCreated", to: () => "app/parties",
  }),
  "package.active": op({
    schema: z.object({ packageId: uuid, active: z.enum(["0", "1"]) }),
    run: (c, d) => sql`update app.party_packages set active = ${d.active === "1"}
      where id = ${d.packageId}::uuid and organization_id = ${c.orgId}::uuid returning id`,
    ok: "saved", to: () => "app/parties",
  }),
  "party.create": op({
    schema: z.object({ resourceId: uuid, date, startTime: hhmm, packageId: z.union([z.literal(""), uuid]).transform((v) => v || null),
      duration: optInt(60, 480), hostName: text(2, 120), hostPhone: phone, celebrantName: optText(120),
      celebrantAge: optInt(1, 120), guests: int(1, 500), notes: optText(2000) })
      .refine((d) => d.packageId !== null || d.duration !== null),
    run: (_c, d) => sql`select app.create_party(${d.resourceId}::uuid, ${instant(d.date, d.startTime)}::timestamptz,
      ${d.packageId}::uuid, ${d.duration}, ${d.hostName}, ${d.hostPhone}, ${d.celebrantName}, ${d.celebrantAge}, ${d.guests},
      ${d.notes}) as id`,
    ok: "partyCreated", to: () => "app/parties",
  }),
  "party.transition": op({
    schema: z.object({ partyId: uuid, to: z.enum(["cancelled", "completed"]), reason: optReason }),
    run: (_c, d) => sql`select app.transition_party(${d.partyId}::uuid, ${d.to}, ${d.reason})`,
    ok: "saved", to: () => "app/parties",
  }),
};

export type SportsOp = keyof typeof OPS;

function back(locale: string, target: string, status: { ok?: string; error?: string }): never {
  const [path, query = ""] = target.split("?");
  const safe = SAFE_BACK.test(path ?? "") ? path : "app/games";
  const qs = new URLSearchParams(query);
  for (const [k, v] of Object.entries(status)) if (v) qs.set(k, v);
  revalidatePath(`/${locale}/app`, "layout");
  redirect(`/${locale}/${safe}${qs.size ? `?${qs}` : ""}`);
}

export async function sportsAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const actor = await authorize(locale, "sports.manage");
  const ret = String(form.get("back") ?? "app/games");
  const op = OPS[String(form.get("op"))];
  if (!op) back(locale, ret, { error: "validation" });
  if (!(await checkRateLimit("mutation", actor.userId))) back(locale, ret, { error: "rateLimited" });

  const input = Object.fromEntries([...form.entries()].filter(([k]) => !["locale", "back", "op"].includes(k) && !k.startsWith("$")));
  // Unchecked checkboxes are absent from FormData.
  for (const k of ["doubleRound", "ticketed", "membersOnly"]) if (!(k in input) && form.get("op") !== "game.membersOnly") input[k] = "";
  const parsed = op!.schema.safeParse(input);
  if (!parsed.success) back(locale, ret, { error: "validation" });

  let target = ret;
  let status: { ok?: string; error?: string } = { ok: op!.ok };
  try {
    const rows = (await asCurrentUser(actor.claims, (tx) =>
      tx.execute(op!.run({ actor, orgId: actor.organization.organizationId }, parsed.data)),
    )) as unknown as Record<string, unknown>[];
    // RLS-filtered UPDATEs affect zero rows instead of failing: report that as "not permitted / not editable now".
    if (Array.isArray(rows) && rows.length === 0) status = { error: "sportsNotAllowed" };
    else if (op!.to) target = op!.to(rows[0], parsed.data);
  } catch (e) {
    status = { error: errorKey(e) };
  }
  back(locale, target, status);
}
