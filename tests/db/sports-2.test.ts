/**
 * Sports & events part 2 (D-051, migration 1600): match events + player stats, group stage → knockout, and the
 * organizer portal (requests, approval through the engine, own-games-only access).
 */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import { at, book, bookingOrg, futureDate, statusOf, type Venue } from "./booking-fixtures";
import { addMember, admin, createUser, expectSqlState, newInviteToken, sqlAs, systemRoleId } from "./helpers";

let V: Venue;
let owner: string, mgr: string, recep: string;
let org1: string, org2: string; // organizers
const D = futureDate(55);
const q = <T extends Record<string, unknown> = Record<string, unknown>>(user: string, query: ReturnType<typeof sql>) =>
  sqlAs<T>(user, "aal2", query);
const one = async <T,>(p: Promise<Record<string, unknown>[]>, k = "v") => (await p)[0]![k] as T;

beforeAll(async () => {
  V = await bookingOrg();
  owner = V.owner.id;
  mgr = V.members.manager!.id;
  recep = V.members.receptionist!.id;
  org1 = (await createUser("organizer1")).id;
  org2 = (await createUser("organizer2")).id;
  await addMember(V.orgId, org1, "organizer");
  await addMember(V.orgId, org2, "organizer");
});

const team = (name: string) => one<string>(q(mgr, sql`insert into app.teams (organization_id, name, created_by)
  values (${V.orgId}::uuid, ${name}, ${mgr}::uuid) returning id as v`));
const member = (teamId: string, name: string) => one<string>(q(mgr, sql`insert into app.team_members (organization_id, team_id, player_name)
  values (${V.orgId}::uuid, ${teamId}::uuid, ${name}) returning id as v`));
async function competition(format: string, teams: string[], extra: { groups?: number; advance?: number } = {}) {
  const id = await one<string>(q(mgr, sql`insert into app.competitions (organization_id, name, format, group_count, advance_per_group, created_by)
    values (${V.orgId}::uuid, ${`DEMO ${format} ${Math.random().toString(36).slice(2, 7)}`}, ${format}, ${extra.groups ?? null},
            ${extra.advance ?? 2}, ${mgr}::uuid) returning id as v`));
  for (const [i, t] of teams.entries()) {
    await q(mgr, sql`insert into app.competition_teams (organization_id, competition_id, team_id, seed)
      values (${V.orgId}::uuid, ${id}::uuid, ${t}::uuid, ${i + 1})`);
  }
  return id;
}
type M = { id: string; round: number; stage: string; group_label: string | null; home_team_id: string | null; away_team_id: string | null; status: string; is_bye: boolean };
const matchesOf = async (c: string) => (await admin`select id, round, stage, group_label, home_team_id, away_team_id, status, is_bye
  from app.matches where competition_id = ${c} order by round, match_no`) as unknown as M[];
const result = (match: string, h: number, a: number, hp: number | null = null, ap: number | null = null) =>
  q(mgr, sql`select app.record_match_result(${match}::uuid, ${h}::smallint, ${a}::smallint, ${hp}::smallint, ${ap}::smallint)`);
const event = (match: string, teamId: string, kind: string, memberId: string | null, name = "DEMO Player") =>
  q(mgr, sql`insert into app.match_events (organization_id, match_id, team_id, member_id, player_name, kind, minute, created_by)
    values (${V.orgId}::uuid, ${match}::uuid, ${teamId}::uuid, ${memberId}::uuid, ${name}, ${kind}, 10, ${mgr}::uuid) returning id`);

describe("match events and player statistics", () => {
  it("records goals, assists and cards; goals can never exceed the score; stats are derived", async () => {
    const a = await team("DEMO Ev Alpha");
    const b = await team("DEMO Ev Beta");
    const outsider = await team("DEMO Ev Outsider");
    const striker = await member(a, "DEMO Striker");
    const keeper = await member(b, "DEMO Keeper");
    const c = await competition("league", [a, b]);
    await q(mgr, sql`select app.generate_fixtures(${c}::uuid)`);
    const [m] = await matchesOf(c);
    const home = m!.home_team_id!;
    const homeScorer = home === a ? striker : keeper;
    await result(m!.id, 2, 0);

    await event(m!.id, home, "goal", homeScorer);
    await event(m!.id, home, "goal", homeScorer);
    await expectSqlState(event(m!.id, home, "goal", homeScorer), "AW053");                 // 3 goals > score 2
    await expectSqlState(event(m!.id, outsider, "yellow", null), "AW053");                 // team not in match
    await expectSqlState(event(m!.id, home, "yellow", home === a ? keeper : striker), "AW053"); // player of the other team
    await event(m!.id, home, "assist", null, "DEMO Winger");
    await event(m!.id, home === a ? b : a, "yellow", null, "DEMO Defender");
    await expectSqlState(result(m!.id, 1, 0), "AW053");                                    // score below recorded goals

    const stats = await q<{ player_name: string; goals: number; assists: number; yellow_cards: number }>(recep, sql`
      select player_name, goals, assists, yellow_cards from app.competition_player_stats where competition_id = ${c}::uuid order by player_name`);
    const byName = Object.fromEntries(stats.map((s) => [s.player_name, s]));
    expect(byName[home === a ? "DEMO Striker" : "DEMO Keeper"]).toMatchObject({ goals: 2 });
    expect(byName["DEMO Winger"]).toMatchObject({ assists: 1 });
    expect(byName["DEMO Defender"]).toMatchObject({ yellow_cards: 1 });

    // Removal is a soft delete (no DELETE grants anywhere); removed events drop out of the stats.
    const [goal] = await admin`select id from app.match_events where match_id = ${m!.id} and kind = 'goal' limit 1`;
    await q(mgr, sql`update app.match_events set removed_at = now() where id = ${goal!.id as string}::uuid`);
    const after = await q<{ goals: number }>(mgr, sql`select goals from app.competition_player_stats
      where competition_id = ${c}::uuid and player_key = ${homeScorer}`);
    expect(after[0]!.goals).toBe(1);
    await expectSqlState(q(mgr, sql`delete from app.match_events where id = ${goal!.id as string}::uuid`), "42501");
  });
});

describe("group stage + knockout", () => {
  it("snake-seeds groups, plays round robins, then a bracket that keeps group mates apart", async () => {
    const ts: string[] = [];
    for (let i = 1; i <= 8; i++) ts.push(await team(`DEMO Grp ${i}`));
    const c = await competition("group_knockout", ts, { groups: 2, advance: 2 });
    expect(Number(await one(q(mgr, sql`select app.generate_fixtures(${c}::uuid) as v`)))).toBe(12);
    const groups = await admin`select team_id, group_label from app.competition_teams where competition_id = ${c}`;
    const g = Object.fromEntries(groups.map((r) => [r.team_id, r.group_label]));
    expect([1, 4, 5, 8].map((s) => g[ts[s - 1]!])).toEqual(["A", "A", "A", "A"]);
    expect([2, 3, 6, 7].map((s) => g[ts[s - 1]!])).toEqual(["B", "B", "B", "B"]);

    await expectSqlState(q(mgr, sql`select app.advance_to_knockout(${c}::uuid)`), "AW052"); // results missing
    // Lower seed number wins every group match → seeds 1, 4 top group A; 2, 3 top group B.
    const seedOf = (id: string) => ts.indexOf(id) + 1;
    for (const m of await matchesOf(c)) {
      const homeWins = seedOf(m.home_team_id!) < seedOf(m.away_team_id!);
      await result(m.id, homeWins ? 1 : 0, homeWins ? 0 : 1);
    }
    expect((await admin`select status from app.competitions where id = ${c}`)[0]!.status).toBe("in_progress"); // not done yet

    expect(Number(await one(q(mgr, sql`select app.advance_to_knockout(${c}::uuid) as v`)))).toBe(3); // 2 semis + final
    const ko = (await matchesOf(c)).filter((m) => m.stage === "knockout");
    const semis = ko.filter((m) => m.round === Math.min(...ko.map((k) => k.round)));
    const pairs = semis.map((m) => [seedOf(m.home_team_id!), seedOf(m.away_team_id!)].sort((x, y) => x - y));
    expect(pairs).toEqual(expect.arrayContaining([[1, 3], [2, 4]])); // A1 v B2, B1 v A2
    await expectSqlState(q(mgr, sql`select app.advance_to_knockout(${c}::uuid)`), "AW052");      // only once
    const groupMatch = (await matchesOf(c)).find((m) => m.stage === "group")!;
    await expectSqlState(result(groupMatch.id, 5, 5), "AW055");                                  // groups locked

    for (const s of semis) await result(s.id, 1, 1, 5, 4);
    const fin = (await matchesOf(c)).find((m) => m.stage === "knockout" && m.round === Math.max(...ko.map((k) => k.round)))!;
    await result(fin.id, 0, 3);
    expect((await admin`select status from app.competitions where id = ${c}`)[0]!.status).toBe("completed");
    const table = await q<{ group_label: string }>(recep, sql`select group_label from app.competition_standings where competition_id = ${c}::uuid`);
    expect(table).toHaveLength(8);
  });
});

describe("organizer portal", () => {
  const request = (user: string, start: string, end: string, title = "DEMO Organizer game") =>
    one<string>(sqlAs(user, "aal2", sql`select app.request_game(${V.orgId}::uuid, ${V.resources["PITCH-1"]!}::uuid,
      ${at(D, start).toISOString()}::timestamptz, ${at(D, end).toISOString()}::timestamptz, ${title}, '6v6', 'open', 10, 3000, null) as v`));

  it("organizers can be invited; other non-staff roles still cannot", async () => {
    const t1 = newInviteToken();
    await q(owner, sql`insert into app.organization_invitations (organization_id, email, role_id, token_hash, invited_by, expires_at)
      values (${V.orgId}::uuid, 'org-invite@test.invalid', ${await systemRoleId("organizer")}::uuid, ${t1.hash}, ${owner}::uuid, now() + interval '7 days')`);
    const t2 = newInviteToken();
    await expectSqlState(q(owner, sql`insert into app.organization_invitations (organization_id, email, role_id, token_hash, invited_by, expires_at)
      values (${V.orgId}::uuid, 'cust-invite@test.invalid', ${await systemRoleId("customer")}::uuid, ${t2.hash}, ${owner}::uuid, now() + interval '7 days')`), "22023");
  });

  it("organizers need an MFA session (aal2), like staff (D-053)", async () => {
    await expectSqlState(sqlAs(org1, "aal1", sql`select app.request_game(${V.orgId}::uuid, ${V.resources["PITCH-2"]!}::uuid,
      ${at(D, "10:00").toISOString()}::timestamptz, ${at(D, "11:00").toISOString()}::timestamptz, 'DEMO aal1', '6v6', 'open', 10, null, null)`), "42501");
    expect(await sqlAs(org1, "aal1", sql`select * from app.my_permissions(${V.orgId}::uuid)`)).toEqual([]);
  });

  it("request → staff approval books the pitch and links the game to its organizer", async () => {
    const r = await request(org1, "18:00", "19:00");
    // Each organizer sees only their own requests; staff see all.
    expect(await sqlAs(org2, "aal2", sql`select id from app.game_requests where id = ${r}::uuid`)).toEqual([]);
    expect(await q(recep, sql`select id from app.game_requests where id = ${r}::uuid`)).toHaveLength(1);
    await expectSqlState(sqlAs(org1, "aal2", sql`select app.decide_game_request(${r}::uuid, true)`), "42501"); // cannot self-approve

    const game = await one<string>(q(recep, sql`select app.decide_game_request(${r}::uuid, true) as v`));
    const [row] = await admin`select g.organizer_user_id, b.kind, b.status from app.games g join app.bookings b on b.id = g.booking_id where g.id = ${game}`;
    expect(row).toMatchObject({ organizer_user_id: org1, kind: "game", status: "confirmed" });
    await expectSqlState(book(mgr, { resource: V.resources["FULL-DOME"]!, start: at(D, "18:00"), end: at(D, "19:00") }), "23P01");

    // The organizer runs registrations of their own game (MFA required for organizers too, D-053)…
    expect(await one(sqlAs(org1, "aal2", sql`select app.register_game_player(${game}::uuid, 'DEMO Guest', '+971500000099') as v`))).toBe("registered");
    const regs = await sqlAs<{ player_name: string }>(org1, "aal2", sql`select player_name from app.game_registrations where game_id = ${game}::uuid`);
    expect(regs.map((x) => x.player_name)).toEqual(["DEMO Guest"]);
    await sqlAs(org1, "aal2", sql`select app.transition_game(${game}::uuid, 'closed')`);
    // …but cannot cancel it (that releases the pitch), and another organizer cannot touch it.
    await expectSqlState(sqlAs(org1, "aal2", sql`select app.transition_game(${game}::uuid, 'cancelled', 'DEMO no')`), "42501");
    await expectSqlState(sqlAs(org2, "aal2", sql`select app.register_game_player(${game}::uuid, 'DEMO X', null)`), "42501");
    expect(await sqlAs(org2, "aal2", sql`select id from app.games where id = ${game}::uuid`)).toEqual([]);
    // Organizers never see bookings, prices or other people's games.
    expect(await sqlAs(org1, "aal2", sql`select id from app.bookings`)).toEqual([]);
    expect(await sqlAs(org1, "aal2", sql`select id from app.pricing_rules`)).toEqual([]);
  });

  it("a conflicting approval changes nothing; rejection needs a reason; withdrawal only while pending", async () => {
    const clash = await request(org2, "18:00", "19:00", "DEMO clash");           // PITCH-1 18:00 is taken
    await expectSqlState(q(mgr, sql`select app.decide_game_request(${clash}::uuid, true)`), "23P01");
    expect((await admin`select status from app.game_requests where id = ${clash}`)[0]!.status).toBe("pending");
    await expectSqlState(q(mgr, sql`select app.decide_game_request(${clash}::uuid, false, ' ')`), "AW024");
    await q(mgr, sql`select app.decide_game_request(${clash}::uuid, false, 'DEMO pitch taken, try 20:00')`);
    await expectSqlState(sqlAs(org2, "aal2", sql`select app.withdraw_game_request(${clash}::uuid)`), "AW020");
    const later = await request(org2, "20:00", "21:00");
    await sqlAs(org2, "aal2", sql`select app.withdraw_game_request(${later}::uuid)`);
    await expectSqlState(sqlAs(org1, "aal2", sql`select app.withdraw_game_request(${later}::uuid)`), "AW023");
    await expectSqlState(sqlAs(org1, "aal2", sql`select app.request_game(${V.orgId}::uuid, ${V.resources["PITCH-2"]!}::uuid,
      now() - interval '1 hour', now(), 'DEMO past', '6v6', 'open', 10, null, null)`), "AW013");
    expect(await statusOf(await one<string>(admin`select booking_id as v from app.games where organizer_user_id = ${org1} limit 1`))).toBe("confirmed");
    void addDays;
  });
});
