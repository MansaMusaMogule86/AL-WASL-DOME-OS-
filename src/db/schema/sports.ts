/**
 * Drizzle mirror of migration 1500 (sports & events, D-050). SQL is the source of truth;
 * tests/db/schema-drift.test.ts fails on any divergence. View app.competition_standings is not mirrored.
 */
import { bigint, boolean, char, date, integer, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { app } from "./organizations";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const money = (name: string) => bigint(name, { mode: "bigint" });
const org = () => uuid("organization_id").notNull();

export const teams = app.table("teams", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  name: text("name").notNull(),
  shortName: text("short_name"),
  category: text("category").notNull(),
  academyId: uuid("academy_id"),
  captainName: text("captain_name"),
  captainPhone: text("captain_phone"),
  color: text("color"),
  status: text("status").notNull(),
  notes: text("notes"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const teamMembers = app.table("team_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  teamId: uuid("team_id").notNull(),
  playerName: text("player_name").notNull(),
  phone: text("phone"),
  shirtNumber: smallint("shirt_number"),
  role: text("role").notNull(),
  active: boolean("active").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const games = app.table("games", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  title: text("title").notNull(),
  format: text("format").notNull(),
  skillLevel: text("skill_level").notNull(),
  resourceId: uuid("resource_id").notNull(),
  bookingId: uuid("booking_id").notNull(),
  startsAt: ts("starts_at").notNull(),
  endsAt: ts("ends_at").notNull(),
  capacity: smallint("capacity").notNull(),
  feeMinor: money("fee_minor"),
  currency: char("currency", { length: 3 }).notNull(),
  organizerName: text("organizer_name"),
  organizerPhone: text("organizer_phone"),
  notes: text("notes"),
  status: text("status").notNull(),
  cancellationReason: text("cancellation_reason"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
  organizerUserId: uuid("organizer_user_id"),
  membersOnly: boolean("members_only").notNull(),
});

export const gameRegistrations = app.table("game_registrations", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  gameId: uuid("game_id").notNull(),
  playerName: text("player_name").notNull(),
  phone: text("phone"),
  side: text("side"),
  status: text("status").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const competitions = app.table("competitions", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  name: text("name").notNull(),
  format: text("format").notNull(),
  seasonLabel: text("season_label"),
  startsOn: date("starts_on"),
  endsOn: date("ends_on"),
  status: text("status").notNull(),
  doubleRound: boolean("double_round").notNull(),
  pointsWin: smallint("points_win").notNull(),
  pointsDraw: smallint("points_draw").notNull(),
  pointsLoss: smallint("points_loss").notNull(),
  matchMinutes: smallint("match_minutes").notNull(),
  maxTeams: smallint("max_teams").notNull(),
  groupCount: smallint("group_count"),
  advancePerGroup: smallint("advance_per_group").notNull(),
  entryFeeMinor: money("entry_fee_minor"),
  currency: char("currency", { length: 3 }).notNull(),
  notes: text("notes"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const competitionTeams = app.table("competition_teams", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  competitionId: uuid("competition_id").notNull(),
  teamId: uuid("team_id").notNull(),
  seed: smallint("seed"),
  status: text("status").notNull(),
  groupLabel: char("group_label", { length: 1 }),
  createdAt: ts("created_at").notNull(),
});

export const matches = app.table("matches", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  competitionId: uuid("competition_id").notNull(),
  round: smallint("round").notNull(),
  matchNo: smallint("match_no").notNull(),
  homeTeamId: uuid("home_team_id"),
  awayTeamId: uuid("away_team_id"),
  resourceId: uuid("resource_id"),
  bookingId: uuid("booking_id"),
  scheduledAt: ts("scheduled_at"),
  status: text("status").notNull(),
  homeScore: smallint("home_score"),
  awayScore: smallint("away_score"),
  homePenalties: smallint("home_penalties"),
  awayPenalties: smallint("away_penalties"),
  winnerTeamId: uuid("winner_team_id"),
  isBye: boolean("is_bye").notNull(),
  nextMatchId: uuid("next_match_id"),
  nextSlot: text("next_slot"),
  stage: text("stage").notNull(),
  groupLabel: char("group_label", { length: 1 }),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const events = app.table("events", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  title: text("title").notNull(),
  kind: text("kind").notNull(),
  description: text("description"),
  startsAt: ts("starts_at").notNull(),
  endsAt: ts("ends_at").notNull(),
  capacity: integer("capacity"),
  isTicketed: boolean("is_ticketed").notNull(),
  organizerName: text("organizer_name"),
  organizerPhone: text("organizer_phone"),
  status: text("status").notNull(),
  cancellationReason: text("cancellation_reason"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const eventResources = app.table("event_resources", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  eventId: uuid("event_id").notNull(),
  resourceId: uuid("resource_id").notNull(),
  bookingId: uuid("booking_id").notNull(),
  createdAt: ts("created_at").notNull(),
});

export const eventTicketTypes = app.table("event_ticket_types", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  eventId: uuid("event_id").notNull(),
  name: text("name").notNull(),
  priceMinor: money("price_minor").notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  quantity: integer("quantity").notNull(),
  active: boolean("active").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const eventTickets = app.table("event_tickets", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  eventId: uuid("event_id").notNull(),
  ticketTypeId: uuid("ticket_type_id").notNull(),
  code: text("code").notNull(),
  holderName: text("holder_name").notNull(),
  holderPhone: text("holder_phone"),
  status: text("status").notNull(),
  paymentStatus: text("payment_status").notNull(),
  issuedBy: uuid("issued_by"),
  issuedAt: ts("issued_at").notNull(),
  checkedInAt: ts("checked_in_at"),
  checkedInBy: uuid("checked_in_by"),
  voidReason: text("void_reason"),
  updatedAt: ts("updated_at").notNull(),
});

export const partyPackages = app.table("party_packages", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar"),
  durationMinutes: smallint("duration_minutes").notNull(),
  maxGuests: smallint("max_guests").notNull(),
  inclusions: text("inclusions"),
  priceMinor: money("price_minor"),
  currency: char("currency", { length: 3 }).notNull(),
  active: boolean("active").notNull(),
  isDemo: boolean("is_demo").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

export const parties = app.table("parties", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  packageId: uuid("package_id"),
  resourceId: uuid("resource_id").notNull(),
  bookingId: uuid("booking_id").notNull(),
  startsAt: ts("starts_at").notNull(),
  endsAt: ts("ends_at").notNull(),
  hostName: text("host_name").notNull(),
  hostPhone: text("host_phone"),
  celebrantName: text("celebrant_name"),
  celebrantAge: smallint("celebrant_age"),
  guestsExpected: smallint("guests_expected").notNull(),
  notes: text("notes"),
  status: text("status").notNull(),
  cancellationReason: text("cancellation_reason"),
  isDemo: boolean("is_demo").notNull(),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

// ---- migration 1600 (D-051)
export const matchEvents = app.table("match_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  matchId: uuid("match_id").notNull(),
  teamId: uuid("team_id").notNull(),
  memberId: uuid("member_id"),
  playerName: text("player_name").notNull(),
  kind: text("kind").notNull(),
  minute: smallint("minute"),
  removedAt: ts("removed_at"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull(),
});

export const gameRequests = app.table("game_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: org(),
  organizerUserId: uuid("organizer_user_id").notNull(),
  resourceId: uuid("resource_id").notNull(),
  startsAt: ts("starts_at").notNull(),
  endsAt: ts("ends_at").notNull(),
  title: text("title").notNull(),
  format: text("format").notNull(),
  skillLevel: text("skill_level").notNull(),
  capacity: smallint("capacity").notNull(),
  feeMinor: money("fee_minor"),
  notes: text("notes"),
  status: text("status").notNull(),
  decisionReason: text("decision_reason"),
  decidedBy: uuid("decided_by"),
  decidedAt: ts("decided_at"),
  gameId: uuid("game_id"),
  isDemo: boolean("is_demo").notNull(),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
});
