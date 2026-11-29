/**
 * Academy operational set (D-048, migration 1200): contract workflow and approval, terms immutability, versioning,
 * allocation through the booking engine (dates, duplicates, conflicts incl. full dome, holidays, concurrency),
 * contract end releasing future sessions, camps, settings, permissions and tenant isolation.
 */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import { at, book, bookingOrg, futureDate, overlapCount, type Venue } from "./booking-fixtures";
import { admin, expectSqlState, orgWithRoles, sqlAs } from "./helpers";

let V: Venue;
let owner: string, mgr: string, recep: string, acct: string;
let academyA: string, academyB: string;
const D0 = futureDate(60); // contract window starts here
const D1 = addDays(D0, 55);

const q = <T extends Record<string, unknown> = Record<string, unknown>>(user: string, query: ReturnType<typeof sql>) =>
  sqlAs<T>(user, "aal2", query);

async function newAcademy(name: string) {
  const [r] = await q<{ id: string }>(owner, sql`insert into app.academies (organization_id, name_en, category, created_by)
    values (${V.orgId}::uuid, ${name}, 'football_academy', ${owner}::uuid) returning id`);
  return r!.id;
}
async function newContract(user: string, academy: string, opts: { holidays?: string[]; starts?: string; ends?: string } = {}) {
  const [r] = await q<{ id: string; reference: string }>(user, sql`
    insert into app.academy_contracts (organization_id, academy_id, title, starts_on, ends_on, holiday_dates, created_by)
    values (${V.orgId}::uuid, ${academy}::uuid, 'DEMO season', ${opts.starts ?? D0}::date, ${opts.ends ?? D1}::date,
            ${`{${(opts.holidays ?? []).join(",")}}`}::date[], ${user}::uuid)
    returning id, reference`);
  return r!;
}
const addSlot = (user: string, contract: string, resource: string, weekday: number, time: string, minutes = 60) =>
  q(user, sql`insert into app.academy_contract_slots (organization_id, contract_id, resource_id, weekday, start_time, duration_minutes)
              values (${V.orgId}::uuid, ${contract}::uuid, ${resource}::uuid, ${weekday}, ${time}::time, ${minutes})`);
const transition = (user: string, id: string, to: string, reason: string | null = null) =>
  q<{ s: string }>(user, sql`select app.transition_academy_contract(${id}::uuid, ${to}, ${reason}) as s`);
const allocate = (user: string, id: string, from: string, to: string, skip = false) =>
  q<{ slot_id: string; series_id: string; created: number; skipped: number }>(user,
    sql`select * from app.allocate_academy_contract(${id}::uuid, ${from}::date, ${to}::date, ${skip})`);
async function activeContract(academy: string, slots: [string, number, string][], holidays: string[] = []) {
  const k = await newContract(mgr, academy, { holidays });
  for (const [res, wd, t] of slots) await addSlot(mgr, k.id, V.resources[res]!, wd, t);
  await transition(mgr, k.id, "pending_approval");
  await transition(owner, k.id, "active");
  return k.id;
}
const isoWeekday = (d: string) => ((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

beforeAll(async () => {
  V = await bookingOrg();
  owner = V.owner.id;
  mgr = V.members.manager!.id;
  recep = V.members.receptionist!.id;
  acct = V.members.accountant!.id;
  academyA = await newAcademy("DEMO Falcons Academy");
  academyB = await newAcademy("DEMO Eagles Academy");
});

describe("contract workflow and approval", () => {
  it("draft gets a generated reference; submit needs a slot; only the owner approves by default", async () => {
    const k = await newContract(mgr, academyA);
    expect(k.reference).toMatch(/^AC-\d{6}-[A-Z0-9]{5}$/);
    await expectSqlState(transition(mgr, k.id, "pending_approval"), "AW043");
    await addSlot(mgr, k.id, V.resources["PITCH-1"]!, 2, "17:00");
    expect((await transition(mgr, k.id, "pending_approval"))[0]!.s).toBe("pending_approval");
    await expectSqlState(transition(mgr, k.id, "active"), "42501");
    expect((await transition(owner, k.id, "active"))[0]!.s).toBe("active");
    const [row] = await admin`select approved_by, approved_at from app.academy_contracts where id = ${k.id}`;
    expect(row!.approved_by).toBe(owner);
    expect(row!.approved_at).not.toBeNull();
  });

  it("only the owner can let managers approve; then managers can", async () => {
    await expectSqlState(q(mgr, sql`insert into app.academy_settings (organization_id, managers_can_approve, updated_by)
                                    values (${V.orgId}::uuid, true, ${mgr}::uuid)`), "42501");
    await q(mgr, sql`insert into app.academy_settings (organization_id, renewal_reminder_days, updated_by)
                     values (${V.orgId}::uuid, 45, ${mgr}::uuid)`);
    await expectSqlState(q(mgr, sql`update app.academy_settings set managers_can_approve = true where organization_id = ${V.orgId}::uuid`), "42501");
    await q(owner, sql`update app.academy_settings set managers_can_approve = true where organization_id = ${V.orgId}::uuid`);
    const k = await newContract(mgr, academyA);
    await addSlot(mgr, k.id, V.resources["PITCH-2"]!, 3, "17:00");
    await transition(mgr, k.id, "pending_approval");
    expect((await transition(mgr, k.id, "active"))[0]!.s).toBe("active");
    await q(owner, sql`update app.academy_settings set managers_can_approve = false where organization_id = ${V.orgId}::uuid`);
  });

  it("rejects invalid transitions and missing reasons", async () => {
    const k = await newContract(mgr, academyA);
    await expectSqlState(transition(mgr, k.id, "active"), "AW040"); // draft → active skips approval
    await expectSqlState(transition(mgr, k.id, "ended", "x"), "AW040");
    await expectSqlState(transition(mgr, k.id, "terminated", null), "AW024");
    expect((await transition(mgr, k.id, "terminated", "duplicate draft"))[0]!.s).toBe("terminated");
    await expectSqlState(transition(mgr, k.id, "draft"), "AW040"); // terminal
  });

  it("invalid date ranges are refused by the table", async () => {
    await expectSqlState(newContract(mgr, academyA, { starts: D1, ends: D0 }), "23514");
  });

  it("terms are editable only while draft; approved terms cannot be rewritten", async () => {
    const id = await activeContract(academyA, [["PITCH-3", 4, "17:00"]]);
    const updated = await q(mgr, sql`update app.academy_contracts set rate_minor = 99999 where id = ${id}::uuid returning id`);
    expect(updated).toHaveLength(0);
    await expectSqlState(q(mgr, sql`update app.academy_contracts set status = 'draft' where id = ${id}::uuid`), "42501");
    const [row] = await admin`select rate_minor, status from app.academy_contracts where id = ${id}`;
    expect(row!.rate_minor).toBeNull();
    expect(row!.status).toBe("active");
  });

  it("renewal creates exactly one next version with copied slots", async () => {
    const id = await activeContract(academyB, [["OUTDOOR-5", 5, "18:00"]]);
    const [r] = await q<{ id: string }>(mgr, sql`select app.renew_academy_contract(${id}::uuid, ${addDays(D1, 1)}::date, ${addDays(D1, 90)}::date) as id`);
    const [n] = await admin`select version, supersedes_id, status from app.academy_contracts where id = ${r!.id}`;
    expect(n).toMatchObject({ version: 2, supersedes_id: id, status: "draft" });
    const [s] = await admin`select count(*)::int as n from app.academy_contract_slots where contract_id = ${r!.id}`;
    expect(s!.n).toBe(1);
    await expectSqlState(q(mgr, sql`select app.renew_academy_contract(${id}::uuid, ${addDays(D1, 1)}::date, ${addDays(D1, 90)}::date)`), "23505");
  });
});

describe("allocation through the booking engine", () => {
  it("creates academy bookings linked to the contract, skipping holiday dates", async () => {
    const wd = isoWeekday(addDays(D0, 7));
    const holiday = addDays(D0, 14);
    const id = await activeContract(academyA, [["PITCH-1", wd, "19:00"]], [holiday]);
    const rows = await allocate(mgr, id, D0, addDays(D0, 27));
    expect(rows).toHaveLength(1);
    const bookings = await admin`select b.kind, b.contact_name, (lower(b.period) at time zone 'Asia/Dubai')::date as d
                                   from app.bookings b join app.recurring_bookings rb on rb.id = b.recurring_booking_id
                                  where rb.academy_contract_id = ${id} order by 3`;
    expect(bookings.every((b) => b.kind === "academy" && b.contact_name === "DEMO Falcons Academy")).toBe(true);
    expect(bookings.map((b) => (b.d as Date).toISOString().slice(0, 10))).not.toContain(holiday);
    expect(rows[0]!.created).toBe(bookings.length);
  });

  it("refuses dates outside the contract, non-active contracts and duplicate allocation", async () => {
    const id = await activeContract(academyA, [["PITCH-2", 1, "07:30"]]);
    await expectSqlState(allocate(mgr, id, addDays(D0, -1), addDays(D0, 6)), "AW041");
    await expectSqlState(allocate(mgr, id, D0, addDays(D0, 190)), "AW041");
    const draft = await newContract(mgr, academyA);
    await addSlot(mgr, draft.id, V.resources["PITCH-2"]!, 1, "10:00");
    await expectSqlState(allocate(mgr, draft.id, D0, addDays(D0, 6)), "AW040");
    // 07:30 is before opening: all-or-nothing allocation fails as a whole.
    await expectSqlState(allocate(mgr, id, D0, addDays(D0, 13)), "AW022");
  });

  it("conflicts across academies, private bookings and the full dome; skip-conflicts books the rest", async () => {
    const d = addDays(D0, 21);
    const wd = isoWeekday(d);
    await book(recep, { resource: V.resources["PITCH-3"]!, start: at(d, "20:00"), end: at(d, "21:00") }); // private
    const fullDome = await activeContract(academyB, [["FULL-DOME", wd, "20:00"]]);
    await expectSqlState(allocate(mgr, fullDome, addDays(D0, 15), addDays(D0, 34)), "AW022");
    const [r] = await allocate(mgr, fullDome, addDays(D0, 15), addDays(D0, 34), true);
    expect(r!.skipped).toBe(1);
    expect(r!.created).toBeGreaterThan(0);
    // Pitch 1 for another academy at the same time is now blocked by the full-dome allocation.
    const other = await activeContract(academyA, [["PITCH-1", wd, "20:00"]]);
    await expectSqlState(allocate(mgr, other, addDays(D0, 15), addDays(D0, 34)), "AW022");
    expect(await overlapCount(V.orgId)).toBe(0);
  });

  it("a second allocation over the same dates is refused; concurrent attempts produce one series", async () => {
    const wd = isoWeekday(addDays(D0, 1));
    const id = await activeContract(academyB, [["PITCH-2", wd, "21:00"]]);
    const results = await Promise.allSettled([allocate(mgr, id, D0, addDays(D0, 20)), allocate(mgr, id, D0, addDays(D0, 20))]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const [n] = await admin`select count(*)::int as n from app.recurring_bookings where academy_contract_id = ${id}`;
    expect(n!.n).toBe(1);
    await expectSqlState(allocate(mgr, id, addDays(D0, 10), addDays(D0, 30)), "AW042");
  });

  it("ending a contract cancels its future sessions and keeps the history", async () => {
    const wd = isoWeekday(addDays(D0, 2));
    const id = await activeContract(academyA, [["OUTDOOR-5", wd, "10:00"]]);
    const [r] = await allocate(mgr, id, D0, addDays(D0, 27));
    await expectSqlState(transition(mgr, id, "ended", null), "AW024");
    await transition(mgr, id, "ended", "season finished early");
    const rows = await admin`select status from app.bookings where recurring_booking_id = ${r!.series_id}`;
    expect(rows.length).toBe(r!.created);
    expect(rows.every((b) => b.status === "cancelled")).toBe(true);
    const [s] = await admin`select status from app.recurring_bookings where id = ${r!.series_id}`;
    expect(s!.status).toBe("ended");
    const audit = await admin`select action from app.audit_logs where entity_type = 'academy_contracts' and entity_id = ${id}`;
    expect(audit.length).toBeGreaterThanOrEqual(3); // insert, submit, approve, end
  });
});

describe("camps", () => {
  it("schedules sessions on the chosen weekdays only, then cancels future sessions", async () => {
    const start = addDays(D0, 70);
    const [m] = await q<{ id: string }>(mgr, sql`
      insert into app.academy_camps (organization_id, academy_id, name, starts_on, ends_on, weekdays, start_time,
                                     duration_minutes, resource_id, capacity, created_by)
      values (${V.orgId}::uuid, ${academyB}::uuid, 'DEMO Winter Camp', ${start}::date, ${addDays(start, 13)}::date,
              '{1,3,5}', '09:00', 120, ${V.resources["PITCH-1"]!}::uuid, 24, ${mgr}::uuid) returning id`);
    const rows = await q<{ created: number }>(mgr, sql`select * from app.schedule_academy_camp(${m!.id}::uuid)`);
    expect(rows).toHaveLength(3);
    expect(rows.reduce((s, r) => s + r.created, 0)).toBe(6);
    await expectSqlState(q(mgr, sql`select * from app.schedule_academy_camp(${m!.id}::uuid)`), "AW040");
    const updated = await q(mgr, sql`update app.academy_camps set capacity = 99 where id = ${m!.id}::uuid returning id`);
    expect(updated).toHaveLength(0); // scheduled camps are not edited in place
    const [c] = await q<{ n: number }>(mgr, sql`select app.cancel_academy_camp(${m!.id}::uuid, 'weather') as n`);
    expect(c!.n).toBe(6);
  });
});

describe("permissions and isolation", () => {
  it("receptionists and accountants can read but not create contracts, camps or settings, nor allocate", async () => {
    await expectSqlState(newContract(recep, academyA), "42501");
    await expectSqlState(newContract(acct, academyA), "42501");
    const id = await activeContract(academyA, [["PITCH-3", 6, "11:00"]]);
    await expectSqlState(allocate(recep, id, D0, addDays(D0, 6)), "42501");
    await expectSqlState(transition(recep, id, "suspended", "x y z"), "42501");
    expect((await q(acct, sql`select id from app.academy_contracts where id = ${id}::uuid`)).length).toBe(1);
  });

  it("another organization sees nothing and cannot act", async () => {
    const other = await orgWithRoles([], "ops-b");
    const id = await activeContract(academyB, [["PITCH-3", 7, "12:00"]]);
    expect(await q(other.owner.id, sql`select id from app.academy_contracts where id = ${id}::uuid`)).toHaveLength(0);
    await expectSqlState(transition(other.owner.id, id, "suspended", "not mine"), "42501");
    await expectSqlState(allocate(other.owner.id, id, D0, addDays(D0, 6)), "42501");
  });
});
