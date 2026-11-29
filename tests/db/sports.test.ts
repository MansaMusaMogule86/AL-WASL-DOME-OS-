/**
 * Sports & events (D-050, migration 1500). Every pitch use goes through the booking engine; these tests prove the
 * engine still decides availability, and that capacity, waitlist, fixtures, brackets, standings, tickets and parties
 * follow their rules under real roles.
 */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import { at, book, bookingOrg, futureDate, overlapCount, statusOf, type Venue } from "./booking-fixtures";
import { admin, expectSqlState, sqlAs } from "./helpers";

let V: Venue;
let mgr: string, recep: string, acct: string, ops: string;
const D = futureDate(50);
const q = <T extends Record<string, unknown> = Record<string, unknown>>(user: string, query: ReturnType<typeof sql>) =>
  sqlAs<T>(user, "aal2", query);
const one = async <T,>(p: Promise<Record<string, unknown>[]>, k = "v") => (await p)[0]![k] as T;

beforeAll(async () => {
  V = await bookingOrg();
  mgr = V.members.manager!.id;
  recep = V.members.receptionist!.id;
  acct = V.members.accountant!.id;
  ops = V.members.operations!.id;
});

const createGame = (user: string, resource: string, start: Date, end: Date, capacity = 3) =>
  one<string>(q(user, sql`select app.create_game(${resource}::uuid, ${start.toISOString()}::timestamptz, ${end.toISOString()}::timestamptz,
    'DEMO Friday 6-a-side', '6v6', 'open', ${capacity}, 2500, 'DEMO Organizer', '+971500000001', null) as v`));
const register = (user: string, game: string, name: string, phone: string | null) =>
  one<string>(q(user, sql`select app.register_game_player(${game}::uuid, ${name}, ${phone}) as v`));

async function team(name: string) {
  return one<string>(q(mgr, sql`insert into app.teams (organization_id, name, created_by)
    values (${V.orgId}::uuid, ${name}, ${mgr}::uuid) returning id as v`));
}
async function competition(format: "league" | "knockout", teamIds: string[], doubleRound = false) {
  const id = await one<string>(q(mgr, sql`insert into app.competitions (organization_id, name, format, double_round, created_by)
    values (${V.orgId}::uuid, ${`DEMO ${format} ${Math.random().toString(36).slice(2, 7)}`}, ${format}, ${doubleRound}, ${mgr}::uuid) returning id as v`));
  for (const [i, t] of teamIds.entries()) {
    await q(mgr, sql`insert into app.competition_teams (organization_id, competition_id, team_id, seed)
      values (${V.orgId}::uuid, ${id}::uuid, ${t}::uuid, ${i + 1})`);
  }
  return id;
}
const matchesOf = async (comp: string) =>
  (await admin`select id, round, match_no, home_team_id, away_team_id, status, is_bye, winner_team_id, next_match_id
                 from app.matches where competition_id = ${comp} order by round, match_no`) as unknown as {
    id: string; round: number; match_no: number; home_team_id: string | null; away_team_id: string | null;
    status: string; is_bye: boolean; winner_team_id: string | null; next_match_id: string | null;
  }[];
const result = (user: string, match: string, h: number, a: number, hp: number | null = null, ap: number | null = null) =>
  q(user, sql`select app.record_match_result(${match}::uuid, ${h}::smallint, ${a}::smallint, ${hp}::smallint, ${ap}::smallint)`);

describe("games", () => {
  it("books the pitch through the engine; a conflicting booking is refused both ways", async () => {
    const g = await createGame(recep, V.resources["PITCH-1"]!, at(D, "19:00"), at(D, "20:00"));
    const [row] = await admin`select b.kind, b.status from app.games g join app.bookings b on b.id = g.booking_id where g.id = ${g}`;
    expect(row).toMatchObject({ kind: "game", status: "confirmed" });
    // The full dome shares PITCH-1's ground: refused. A booking on the same pitch: refused.
    await expectSqlState(book(mgr, { resource: V.resources["FULL-DOME"]!, start: at(D, "19:30"), end: at(D, "20:30") }), "23P01");
    await expectSqlState(createGame(mgr, V.resources["PITCH-1"]!, at(D, "19:30"), at(D, "20:30")), "23P01");
    expect(await overlapCount(V.orgId)).toBe(0);
  });

  it("fills to capacity, then waitlists; cancelling a place promotes the longest-waiting player", async () => {
    const g = await createGame(recep, V.resources["PITCH-2"]!, at(D, "19:00"), at(D, "20:00"), 2);
    expect(await register(recep, g, "DEMO Ali", "+971500000010")).toBe("registered");
    expect(await register(recep, g, "DEMO Omar", "+971500000011")).toBe("registered");
    expect(await register(recep, g, "DEMO Sara", "+971500000012")).toBe("waitlisted");
    expect(await register(recep, g, "DEMO Huda", null)).toBe("waitlisted");
    await expectSqlState(register(recep, g, "DEMO Ali again", "+971500000010"), "23505"); // same phone twice
    const regs = await admin`select id, player_name, status from app.game_registrations where game_id = ${g} order by created_at`;
    await q(recep, sql`select app.set_game_registration(${regs[0]!.id as string}::uuid, 'cancelled')`);
    const after = await admin`select player_name, status from app.game_registrations where game_id = ${g} order by created_at`;
    expect(after.map((r) => r.status)).toEqual(["cancelled", "registered", "registered", "waitlisted"]); // Sara promoted
    await expectSqlState(q(recep, sql`select app.set_game_registration(${regs[1]!.id as string}::uuid, 'checked_in')`), "AW020"); // too early
  });

  it("cancelling a game needs a reason and frees the pitch; closed games take no registrations", async () => {
    const g = await createGame(recep, V.resources["PITCH-3"]!, at(D, "21:00"), at(D, "22:00"));
    await q(recep, sql`select app.transition_game(${g}::uuid, 'closed')`);
    await expectSqlState(register(recep, g, "DEMO Late", null), "AW050");
    await expectSqlState(q(recep, sql`select app.transition_game(${g}::uuid, 'cancelled', ' ')`), "AW024");
    await q(recep, sql`select app.transition_game(${g}::uuid, 'cancelled', 'DEMO not enough players')`);
    const [b] = await admin`select booking_id from app.games where id = ${g}`;
    expect(await statusOf(b!.booking_id as string)).toBe("cancelled");
    await book(recep, { resource: V.resources["PITCH-3"]!, start: at(D, "21:00"), end: at(D, "22:00") }); // free again
  });

  it("read-only roles can see games but not create or register", async () => {
    await expectSqlState(createGame(acct, V.resources["OUTDOOR-5"]!, at(D, "10:00"), at(D, "11:00")), "42501");
    const seen = await q(acct, sql`select id from app.games where organization_id = ${V.orgId}::uuid`);
    expect(seen.length).toBeGreaterThan(0);
    // Operations runs games too (PERMISSION_MATRIX: OP F).
    await createGame(ops, V.resources["OUTDOOR-5"]!, at(D, "10:00"), at(D, "11:00"));
  });
});

describe("leagues", () => {
  it("round robin: every pair meets exactly once (twice with return legs), odd counts get rest weeks", async () => {
    const ts = [await team("DEMO Lions"), await team("DEMO Tigers"), await team("DEMO Bears"), await team("DEMO Wolves")];
    const c4 = await competition("league", ts);
    expect(Number(await one(q(mgr, sql`select app.generate_fixtures(${c4}::uuid) as v`)))).toBe(6);
    const m4 = await matchesOf(c4);
    const pairs = new Set(m4.map((m) => [m.home_team_id, m.away_team_id].sort().join("|")));
    expect(pairs.size).toBe(6);
    expect(new Set(m4.map((m) => m.round)).size).toBe(3);
    for (const r of [1, 2, 3]) { // no team plays twice in a round
      const inRound = m4.filter((m) => m.round === r).flatMap((m) => [m.home_team_id, m.away_team_id]);
      expect(new Set(inRound).size).toBe(inRound.length);
    }
    await expectSqlState(q(mgr, sql`select app.generate_fixtures(${c4}::uuid)`), "AW052"); // only once

    const c5 = await competition("league", [...ts, await team("DEMO Hawks")]);
    expect(Number(await one(q(mgr, sql`select app.generate_fixtures(${c5}::uuid) as v`)))).toBe(10);
    const cd = await competition("league", ts.slice(0, 3), true);
    expect(Number(await one(q(mgr, sql`select app.generate_fixtures(${cd}::uuid) as v`)))).toBe(6);
  });

  it("standings follow results (3/1/0, goal difference) and the league completes after the last match", async () => {
    const ts = [await team("DEMO Alpha"), await team("DEMO Beta"), await team("DEMO Gamma")];
    const c = await competition("league", ts);
    await q(mgr, sql`select app.generate_fixtures(${c}::uuid)`);
    const ms = await matchesOf(c);
    const score = (home: string, away: string) => ms.find((m) => m.home_team_id === home && m.away_team_id === away)
      ?? ms.find((m) => m.home_team_id === away && m.away_team_id === home)!;
    const play = async (a: string, b: string, ga: number, gb: number) => {
      const m = score(a, b);
      return m.home_team_id === a ? result(mgr, m.id, ga, gb) : result(mgr, m.id, gb, ga);
    };
    await play(ts[0]!, ts[1]!, 3, 1);  // Alpha beats Beta
    await play(ts[1]!, ts[2]!, 2, 2);  // Beta draws Gamma
    expect((await admin`select status from app.competitions where id = ${c}`)[0]!.status).toBe("in_progress");
    await play(ts[0]!, ts[2]!, 0, 1);  // Gamma beats Alpha
    const table = await q<{ team_name: string; played: number; points: number; goal_difference: number }>(acct,
      sql`select team_name, played, points, goal_difference from app.competition_standings
           where competition_id = ${c}::uuid order by points desc, goal_difference desc, goals_for desc, team_name`);
    expect(table.map((r) => [r.team_name, r.played, r.points, r.goal_difference])).toEqual([
      ["DEMO Gamma", 2, 4, 1], ["DEMO Alpha", 2, 3, 1], ["DEMO Beta", 2, 1, -2],
    ]);
    expect((await admin`select status from app.competitions where id = ${c}`)[0]!.status).toBe("completed");
    // Settings are frozen once fixtures exist (RLS allows edits only in draft).
    const changed = await q(mgr, sql`update app.competitions set points_win = 2 where id = ${c}::uuid returning id`);
    expect(changed).toEqual([]);
  });
});

describe("knockouts", () => {
  it("5 teams → 8-slot bracket, top seeds get byes, winners advance, penalties decide draws", async () => {
    const ts = [];
    for (const n of ["One", "Two", "Three", "Four", "Five"]) ts.push(await team(`DEMO KO ${n}`));
    const c = await competition("knockout", ts);
    expect(Number(await one(q(mgr, sql`select app.generate_fixtures(${c}::uuid) as v`)))).toBe(7);
    let ms = await matchesOf(c);
    const r1 = ms.filter((m) => m.round === 1);
    expect(r1.filter((m) => m.is_bye).map((m) => m.winner_team_id).sort()).toEqual([ts[0], ts[1], ts[2]].sort());
    const real = r1.find((m) => !m.is_bye)!; // seed 4 v seed 5
    expect([real.home_team_id, real.away_team_id].sort()).toEqual([ts[3], ts[4]].sort());

    await expectSqlState(result(mgr, real.id, 1, 1), "AW053");          // knockout draw without penalties
    await result(mgr, real.id, 1, 1, 4, 3);                              // home wins on penalties
    ms = await matchesOf(c);
    const semi = ms.find((m) => m.id === real.next_match_id)!;
    expect([semi.home_team_id, semi.away_team_id]).toContain(real.home_team_id);
    expect([semi.home_team_id, semi.away_team_id]).toContain(ts[0]);    // seed 1 waits for the 4/5 winner

    const semis = ms.filter((m) => m.round === 2);
    for (const s of semis) await result(mgr, s.id, 2, 0);                // home sides win
    await expectSqlState(result(mgr, real.id, 0, 2), "AW055"); // changing a result after next round
    const fin = (await matchesOf(c)).find((m) => m.round === 3)!;
    expect(fin.home_team_id && fin.away_team_id).toBeTruthy();
    await result(mgr, fin.id, 3, 2);
    expect((await admin`select status from app.competitions where id = ${c}`)[0]!.status).toBe("completed");
  });

  it("matches are booked through the engine; rescheduling releases the old booking", async () => {
    const ts = [await team("DEMO Sched A"), await team("DEMO Sched B")];
    const c = await competition("knockout", ts);
    await q(mgr, sql`select app.generate_fixtures(${c}::uuid)`);
    const [m] = await matchesOf(c);
    const day = addDays(D, 1);
    const first = await one<string>(q(recep, sql`select app.schedule_match(${m!.id}::uuid, ${V.resources["PITCH-1"]!}::uuid, ${at(day, "18:00").toISOString()}::timestamptz) as v`));
    await expectSqlState(book(mgr, { resource: V.resources["PITCH-1"]!, start: at(day, "18:00"), end: at(day, "19:00") }), "23P01");
    const second = await one<string>(q(recep, sql`select app.schedule_match(${m!.id}::uuid, ${V.resources["PITCH-2"]!}::uuid, ${at(day, "20:00").toISOString()}::timestamptz) as v`));
    expect(await statusOf(first)).toBe("cancelled");
    expect(await statusOf(second)).toBe("confirmed");
    await book(mgr, { resource: V.resources["PITCH-1"]!, start: at(day, "18:00"), end: at(day, "19:00") }); // freed
    expect(await overlapCount(V.orgId)).toBe(0);
  });
});

describe("events and tickets", () => {
  async function event(capacity: number | null) {
    return one<string>(q(mgr, sql`insert into app.events (organization_id, title, kind, starts_at, ends_at, capacity, is_ticketed, created_by)
      values (${V.orgId}::uuid, 'DEMO Final screening', 'screening', ${at(addDays(D, 2), "18:00").toISOString()}::timestamptz,
              ${at(addDays(D, 2), "21:00").toISOString()}::timestamptz, ${capacity}, true, ${mgr}::uuid) returning id as v`));
  }
  const ticketType = (e: string, name: string, price: number, qty: number) =>
    one<string>(q(mgr, sql`insert into app.event_ticket_types (organization_id, event_id, name, price_minor, quantity)
      values (${V.orgId}::uuid, ${e}::uuid, ${name}, ${price}, ${qty}) returning id as v`));
  const issue = (user: string, tt: string, n: number) =>
    q<{ v: string }>(user, sql`select v from app.issue_event_tickets(${tt}::uuid, ${n}, 'DEMO Holder', '+971500000020') as v`);

  it("publishing needs a ticket type; issuance respects type quantity and event capacity; payment is never collected", async () => {
    const e = await event(5);
    await expectSqlState(q(mgr, sql`select app.transition_event(${e}::uuid, 'published')`), "AW050");
    const std = await ticketType(e, "Standard", 3500, 4);
    const vip = await ticketType(e, "Guest list", 0, 10);
    await expectSqlState(issue(recep, std, 1), "AW050"); // still draft
    await q(mgr, sql`select app.transition_event(${e}::uuid, 'published')`);
    const codes = await issue(recep, std, 3);
    expect(codes.map((r) => r.v).every((c) => /^TK-[A-Z0-9]{8}$/.test(c))).toBe(true);
    await expectSqlState(issue(recep, std, 2), "AW051");     // type has 1 left
    await issue(recep, vip, 2);                               // 5 = event capacity
    await expectSqlState(issue(recep, vip, 1), "AW051");      // event full
    const pay = await admin`select t.payment_status, tt.price_minor from app.event_tickets t
                            join app.event_ticket_types tt on tt.id = t.ticket_type_id where t.event_id = ${e}`;
    for (const r of pay) expect(r.payment_status).toBe(Number(r.price_minor) > 0 ? "not_collected" : "complimentary");
  });

  it("a code checks in once; void and unknown codes are refused; cancelling voids unused tickets and frees resources", async () => {
    const e = await event(null);
    const tt = await ticketType(e, "Entry", 0, 50);
    await q(mgr, sql`select app.transition_event(${e}::uuid, 'published')`);
    await q(mgr, sql`select app.add_event_resource(${e}::uuid, ${V.resources["PARTY"]!}::uuid)`);
    const [a, b] = (await issue(recep, tt, 2)).map((r) => r.v);
    await q(recep, sql`select app.check_in_ticket(${V.orgId}::uuid, ${a!.toLowerCase()})`);
    await expectSqlState(q(recep, sql`select app.check_in_ticket(${V.orgId}::uuid, ${a!})`), "AW054");
    await expectSqlState(q(recep, sql`select app.check_in_ticket(${V.orgId}::uuid, 'TK-NOPE0000')`), "AW054");
    await expectSqlState(q(acct, sql`select app.check_in_ticket(${V.orgId}::uuid, ${b!})`), "42501");

    await q(mgr, sql`select app.transition_event(${e}::uuid, 'cancelled', 'DEMO weather')`);
    const t = await admin`select code, status from app.event_tickets where event_id = ${e} order by code`;
    expect(Object.fromEntries(t.map((r) => [r.code, r.status]))).toEqual({ [a!]: "checked_in", [b!]: "void" });
    const [er] = await admin`select booking_id from app.event_resources where event_id = ${e}`;
    expect(await statusOf(er!.booking_id as string)).toBe("cancelled");
  });
});

describe("parties", () => {
  it("package sets the duration and guest limit; the party area is booked through the engine; cancel frees it", async () => {
    const pk = await one<string>(q(mgr, sql`insert into app.party_packages (organization_id, name_en, duration_minutes, max_guests)
      values (${V.orgId}::uuid, 'DEMO Birthday 2h', 120, 20) returning id as v`));
    const day = addDays(D, 3);
    const create = (guests: number, start: string) => one<string>(q(recep, sql`select app.create_party(${V.resources["PARTY"]!}::uuid,
      ${at(day, start).toISOString()}::timestamptz, ${pk}::uuid, null, 'DEMO Parent', '+971500000030', 'DEMO Kid', 7, ${guests}, null) as v`));
    await expectSqlState(create(25, "15:00"), "AW051");
    const p = await create(18, "15:00");
    const [row] = await admin`select ends_at - starts_at as len, booking_id from app.parties where id = ${p}`;
    expect(String(row!.len)).toMatch(/02:00:00/);
    await expectSqlState(create(10, "16:00"), "23P01"); // overlaps
    await q(recep, sql`select app.transition_party(${p}::uuid, 'cancelled', 'DEMO rescheduled')`);
    expect(await statusOf(row!.booking_id as string)).toBe("cancelled");
    await create(10, "16:00");
  });
});

describe("isolation", () => {
  it("another organization and aal1 sessions see nothing", async () => {
    const other = await bookingOrg(["receptionist"]);
    for (const tbl of ["games", "teams", "competitions", "events", "event_tickets", "parties"]) {
      const rows = await q(other.owner.id, sql.raw(`select id from app.${tbl} where organization_id = '${V.orgId}'`));
      expect(rows, tbl).toEqual([]);
    }
    expect(await sqlAs(recep, "aal1", sql`select id from app.games`)).toEqual([]);
    await expectSqlState(q(other.owner.id, sql`select app.check_in_ticket(${V.orgId}::uuid, 'TK-AAAAAAAA')`), "42501");
  });
});
