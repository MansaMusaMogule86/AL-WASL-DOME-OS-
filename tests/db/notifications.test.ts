/**
 * In-app notifications (D-049, migration 1400): derived from audit_logs in the same transaction, fanned out by
 * permission, never to the actor, respecting opt-outs; recipients see and mark only their own; tenant isolation;
 * one series notification instead of one per occurrence; retention purge.
 */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import { at, book, bookingOrg, futureDate, type Venue } from "./booking-fixtures";
import { addMember, admin, createUser, expectSqlState, sqlAs } from "./helpers";

let V: Venue;
let owner: string, mgr: string, recep: string, acct: string;
const D = futureDate(45);

type N = { recipient_user_id: string; kind: string; category: string; severity: string; params: Record<string, unknown>; link_path: string; is_demo: boolean };
const forEntity = async (entityId: string) =>
  (await admin`select recipient_user_id, kind, category, severity, params, link_path, is_demo
                 from app.notifications where entity_id = ${entityId} order by kind, recipient_user_id`) as unknown as N[];
const recipientsOf = (rows: N[], kind: string) => rows.filter((r) => r.kind === kind).map((r) => r.recipient_user_id).sort();

beforeAll(async () => {
  V = await bookingOrg();
  owner = V.owner.id;
  mgr = V.members.manager!.id;
  recep = V.members.receptionist!.id;
  acct = V.members.accountant!.id;
});

describe("booking notifications", () => {
  it("a confirmed booking notifies holders of bookings.modify except the actor, with renderable params", async () => {
    const id = await book(mgr, { resource: V.resources["PITCH-1"]!, start: at(D, "18:00"), end: at(D, "19:00") });
    const rows = await forEntity(id);
    const confirmed = rows.filter((r) => r.kind === "booking.confirmed");
    // owner + receptionist hold bookings.modify; the manager did it; accountant/operations/marketing do not hold it.
    expect(recipientsOf(rows, "booking.confirmed")).toEqual([owner, recep].sort());
    expect(confirmed[0]).toMatchObject({ category: "bookings", severity: "info", link_path: `/app/reservations/${id}`, is_demo: true });
    expect(confirmed[0]!.params).toMatchObject({ resourceEn: "DEMO PITCH-1", bookingKind: "customer" });
    expect(String(confirmed[0]!.params.reference)).toMatch(/^BK-/);
    expect(new Date(String(confirmed[0]!.params.start)).toISOString()).toBe(at(D, "18:00").toISOString());
    expect(rows.some((r) => r.recipient_user_id === acct || r.recipient_user_id === mgr)).toBe(false);
  });

  it("a held booking notifies nobody until it is confirmed", async () => {
    const id = await book(recep, { resource: V.resources["PITCH-2"]!, start: at(D, "18:00"), end: at(D, "19:00"), holdMinutes: 10 });
    expect(await forEntity(id)).toEqual([]);
    await sqlAs(recep, "aal2", sql`select app.transition_booking(${id}::uuid, 'confirmed')`);
    expect(recipientsOf(await forEntity(id), "booking.confirmed")).toEqual([owner, mgr].sort());
  });

  it("cancellation notifies with the reason; the cancelling user is not notified", async () => {
    const id = await book(mgr, { resource: V.resources["PITCH-3"]!, start: at(D, "20:00"), end: at(D, "21:00") });
    await sqlAs(recep, "aal2", sql`select app.transition_booking(${id}::uuid, 'cancelled', 'DEMO customer called')`);
    const rows = (await forEntity(id)).filter((r) => r.kind === "booking.cancelled");
    expect(rows.map((r) => r.recipient_user_id).sort()).toEqual([owner, mgr].sort());
    expect(rows[0]).toMatchObject({ severity: "warning", params: expect.objectContaining({ reason: "DEMO customer called" }) });
  });

  it("a recurring series notifies once, not once per occurrence", async () => {
    const from = addDays(D, 7);
    const weekday = ((new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
    const [s] = await sqlAs<{ series_id: string; created: number }>(mgr, "aal2",
      sql`select * from app.create_recurring(${V.resources["OUTDOOR-5"]!}::uuid, ${weekday}, '19:00', 60, ${from}::date, ${addDays(from, 21)}::date)`);
    expect(Number(s!.created)).toBe(4);
    const [n] = await admin`select count(*)::int as n from app.notifications n join app.bookings b on b.id::text = n.entity_id
                             where b.recurring_booking_id = ${s!.series_id}`;
    expect(n!.n).toBe(0);
    expect(recipientsOf(await forEntity(s!.series_id), "series.created")).toEqual([owner, recep].sort());

    await sqlAs(mgr, "aal2", sql`select app.cancel_recurring_series(${s!.series_id}::uuid, 'DEMO series ended')`);
    expect(recipientsOf(await forEntity(s!.series_id), "series.cancelled")).toEqual([owner, recep].sort());
  });

  it("a muted category is not delivered; other categories still are", async () => {
    await sqlAs(recep, "aal2", sql`insert into app.notification_preferences (organization_id, user_id, category, enabled)
                                   values (${V.orgId}::uuid, ${recep}::uuid, 'bookings', false)`);
    const id = await book(mgr, { resource: V.resources["PITCH-1"]!, start: at(D, "21:00"), end: at(D, "22:00") });
    expect(recipientsOf(await forEntity(id), "booking.confirmed")).toEqual([owner]);
    await sqlAs(recep, "aal2", sql`update app.notification_preferences set enabled = true
                                   where organization_id = ${V.orgId}::uuid and user_id = ${recep}::uuid and category = 'bookings'`);
    const id2 = await book(mgr, { resource: V.resources["PITCH-2"]!, start: at(D, "21:00"), end: at(D, "22:00") });
    expect(recipientsOf(await forEntity(id2), "booking.confirmed")).toEqual([owner, recep].sort());
  });

  it("a failed (rolled back) change leaves no notification", async () => {
    const before = await admin`select count(*)::int as n from app.notifications where organization_id = ${V.orgId}`;
    // Overlaps the 18:00 PITCH-1 booking above → exclusion violation → whole transaction rolls back.
    await expect(book(mgr, { resource: V.resources["FULL-DOME"]!, start: at(D, "18:00"), end: at(D, "19:00") })).rejects.toThrow();
    const after = await admin`select count(*)::int as n from app.notifications where organization_id = ${V.orgId}`;
    expect(after[0]!.n).toBe(before[0]!.n);
  });
});

describe("approval and staff notifications", () => {
  it("contract submission notifies approvers; the decision notifies the submitter", async () => {
    const [ac] = await sqlAs<{ id: string }>(owner, "aal2", sql`insert into app.academies (organization_id, name_en, category, created_by)
      values (${V.orgId}::uuid, 'DEMO Notify Academy', 'football_academy', ${owner}::uuid) returning id`);
    const [k] = await sqlAs<{ id: string }>(mgr, "aal2", sql`insert into app.academy_contracts
      (organization_id, academy_id, title, starts_on, ends_on, created_by)
      values (${V.orgId}::uuid, ${ac!.id}::uuid, 'DEMO season', ${addDays(D, 30)}::date, ${addDays(D, 60)}::date, ${mgr}::uuid) returning id`);
    await sqlAs(mgr, "aal2", sql`insert into app.academy_contract_slots (organization_id, contract_id, resource_id, weekday, start_time, duration_minutes)
      values (${V.orgId}::uuid, ${k!.id}::uuid, ${V.resources["PITCH-1"]!}::uuid, 3, '16:00', 60)`);
    await sqlAs(mgr, "aal2", sql`select app.transition_academy_contract(${k!.id}::uuid, 'pending_approval')`);
    let rows = await forEntity(k!.id);
    expect(recipientsOf(rows, "contract.approval_requested")).toEqual([owner]); // managers cannot approve by default
    expect(rows[0]).toMatchObject({ category: "approvals", params: expect.objectContaining({ academyEn: "DEMO Notify Academy" }) });

    await sqlAs(owner, "aal2", sql`select app.transition_academy_contract(${k!.id}::uuid, 'active')`);
    rows = await forEntity(k!.id);
    expect(recipientsOf(rows, "contract.approved")).toEqual([mgr]);
    expect(rows.find((r) => r.kind === "contract.approved")!.severity).toBe("success");
  });

  it("role changes notify the affected member; new members notify staff managers", async () => {
    const memberId = V.members.marketing!.memberId;
    const userId = V.members.marketing!.id;
    const [role] = await admin`select id from app.roles where organization_id is null and key = 'auditor'`;
    await sqlAs(owner, "aal2", sql`update app.organization_members set role_id = ${role!.id as string}::uuid where id = ${memberId}::uuid`);
    const [n] = await admin`select kind, params from app.notifications where recipient_user_id = ${userId} and kind = 'staff.role_changed'`;
    expect(n!.params).toMatchObject({ roleKey: "auditor" });

    const u = await createUser("joiner");
    const newMember = await addMember(V.orgId, u.id, "receptionist");
    const joined = await admin`select recipient_user_id from app.notifications
                               where kind = 'staff.member_joined' and entity_id = ${newMember} order by 1`;
    // owner and manager hold staff.manage; the new member is not told about themselves.
    expect(joined.map((r) => r.recipient_user_id)).toEqual([owner, mgr].sort());
  });
});

describe("access control", () => {
  it("recipients see and mark only their own notifications; read_at is the only writable column", async () => {
    const id = await book(mgr, { resource: V.resources["PITCH-3"]!, start: at(D, "22:00"), end: at(D, "23:00") });
    const mine = await sqlAs<{ id: string; recipient_user_id: string }>(recep, "aal2",
      sql`select id, recipient_user_id from app.notifications where entity_id = ${id}`);
    expect(mine.map((r) => r.recipient_user_id)).toEqual([recep]);

    // Updating someone else's row affects nothing (RLS); own row works.
    const theirs = await sqlAs(recep, "aal2", sql`update app.notifications set read_at = now()
                                                where entity_id = ${id} and recipient_user_id = ${owner}::uuid returning id`);
    expect(theirs).toEqual([]);
    const own = await sqlAs(recep, "aal2", sql`update app.notifications set read_at = now() where id = ${mine[0]!.id}::uuid returning id`);
    expect(own).toHaveLength(1);

    await expectSqlState(sqlAs(recep, "aal2", sql`update app.notifications set kind = 'x.y' where id = ${mine[0]!.id}::uuid`), "42501");
    await expectSqlState(sqlAs(recep, "aal2", sql`insert into app.notifications (organization_id, recipient_user_id, category, kind)
                                                 values (${V.orgId}::uuid, ${recep}::uuid, 'system', 'fake.event')`), "42501");
    await expectSqlState(sqlAs(recep, "aal2", sql`delete from app.notifications where id = ${mine[0]!.id}::uuid`), "42501");
  });

  it("nothing is visible at aal1 (MFA required) or to another organization", async () => {
    const aal1 = await sqlAs(recep, "aal1", sql`select id from app.notifications`);
    expect(aal1).toEqual([]);
    const other = await bookingOrg(["receptionist"]);
    const leaked = await sqlAs(other.owner.id, "aal2", sql`select id from app.notifications where organization_id = ${V.orgId}::uuid`);
    expect(leaked).toEqual([]);
    // Preferences cannot be written for another user.
    await expectSqlState(sqlAs(recep, "aal2", sql`insert into app.notification_preferences (organization_id, user_id, category, enabled)
                                                 values (${V.orgId}::uuid, ${owner}::uuid, 'staff', false)`), "42501");
  });
});

describe("retention", () => {
  it("purges read notifications after 90 days and everything after 365", async () => {
    const [a] = await admin`select id from app.notifications where organization_id = ${V.orgId} order by created_at limit 1`;
    const [b] = await admin`select id from app.notifications where organization_id = ${V.orgId} and id <> ${a!.id} order by created_at limit 1`;
    await admin`update app.notifications set read_at = now() - interval '91 days' where id = ${a!.id}`;
    await admin`update app.notifications set read_at = null, created_at = now() - interval '200 days' where id = ${b!.id}`;
    await admin`select app_private.purge_notifications()`;
    const left = await admin`select id from app.notifications where id in (${a!.id}, ${b!.id})`;
    expect(left.map((r) => r.id)).toEqual([b!.id]); // unread and < 365 days is kept
  });
});
