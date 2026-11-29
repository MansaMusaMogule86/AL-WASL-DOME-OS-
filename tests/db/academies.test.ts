/**
 * Academy directory (D-045, migration 0900): permissions, duplicate prevention, tenant isolation,
 * audit trail, verification sources and idempotent research import.
 */
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { pgIntArray, pgTextArray } from "@/lib/pg-array";
import { applyAcademyResearch } from "@/modules/academies/research";
import { researchFile } from "@/modules/academies/schemas";
import { admin, expectSqlState, orgWithRoles, sqlAs } from "./helpers";

let a: Awaited<ReturnType<typeof orgWithRoles>>;
let b: Awaited<ReturnType<typeof orgWithRoles>>;

const insertAcademy = (userId: string, orgId: string, name: string, isDemo = false) =>
  sqlAs<{ id: string }>(
    userId,
    "aal2",
    sql`insert into app.academies (organization_id, name_en, category, created_by, is_demo)
        values (${orgId}::uuid, ${name}, 'football_academy', ${userId}::uuid, ${isDemo})
        returning id`,
  );

beforeAll(async () => {
  a = await orgWithRoles(["manager", "receptionist", "accountant", "marketing", "auditor", "operations"], "acad-a");
  b = await orgWithRoles([], "acad-b");
});

describe("academy directory permissions", () => {
  it("owner and manager create and edit; changes are audited", async () => {
    const [row] = await insertAcademy(a.members.manager!.id, a.orgId, "Test Academy One");
    await sqlAs(a.owner.id, "aal2", sql`update app.academies set relationship_status = 'venue_associated' where id = ${row!.id}::uuid`);
    const audit = await admin`select action from app.audit_logs where entity_type = 'academies' and entity_id = ${row!.id} order by id`;
    expect(audit.map((r) => r.action)).toEqual(["academies.insert", "academies.update"]);
  });

  it("read-only roles can read but not create or edit", async () => {
    const [row] = await insertAcademy(a.owner.id, a.orgId, "Read Only Check");
    for (const role of ["receptionist", "accountant", "marketing", "auditor", "operations"] as const) {
      const visible = await sqlAs(a.members[role]!.id, "aal2", sql`select id from app.academies where id = ${row!.id}::uuid`);
      expect({ role, visible: visible.length }).toEqual({ role, visible: 1 });
      await expectSqlState(insertAcademy(a.members[role]!.id, a.orgId, `Nope ${role}`), "42501");
      const updated = await sqlAs(a.members[role]!.id, "aal2",
        sql`update app.academies set notes = 'x' where id = ${row!.id}::uuid returning id`);
      expect({ role, updated: updated.length }).toEqual({ role, updated: 0 });
    }
  });

  it("nothing is visible at aal1 (MFA required)", async () => {
    const rows = await sqlAs(a.owner.id, "aal1", sql`select id from app.academies`);
    expect(rows).toEqual([]);
  });

  it("the application cannot create DEMO rows or spoof created_by", async () => {
    await expectSqlState(insertAcademy(a.owner.id, a.orgId, "Demo Spoof", true), "42501");
    await expectSqlState(
      sqlAs(a.owner.id, "aal2", sql`insert into app.academies (organization_id, name_en, category, created_by)
                                     values (${a.orgId}::uuid, 'Spoof By', 'other', ${a.members.manager!.id}::uuid)`),
      "42501",
    );
  });
});

describe("duplicate prevention", () => {
  it("names are unique per organization, ignoring case and surrounding spaces", async () => {
    await insertAcademy(a.owner.id, a.orgId, "Unique Name Academy");
    await expectSqlState(insertAcademy(a.owner.id, a.orgId, "  unique name ACADEMY "), "23505");
  });

  it("the same name is allowed in another organization", async () => {
    const [row] = await insertAcademy(b.owner.id, b.orgId, "Unique Name Academy");
    expect(row!.id).toBeTruthy();
  });

  it("one primary contact per academy", async () => {
    const [ac] = await insertAcademy(a.owner.id, a.orgId, "Primary Contact Academy");
    const contact = (name: string) =>
      sqlAs(a.owner.id, "aal2", sql`insert into app.academy_contacts (organization_id, academy_id, full_name, role, phone, is_primary)
                                    values (${a.orgId}::uuid, ${ac!.id}::uuid, ${name}, 'manager', '+971500000001', true)`);
    await contact("First Primary");
    await expectSqlState(contact("Second Primary"), "23505");
  });
});

describe("array columns through Drizzle sql (as used by saveAcademy)", () => {
  it("round-trips programs and weekdays, including quotes, commas, backslashes and empty arrays", async () => {
    const programs = ['U5–U10 "boys", 17:00', "back\\slash", "{braces}"];
    const [row] = await sqlAs<{ programs: string[]; advertised_weekdays: number[] }>(a.owner.id, "aal2", sql`
      insert into app.academies (organization_id, name_en, category, created_by, programs, advertised_weekdays)
      values (${a.orgId}::uuid, 'Array Academy', 'other', ${a.owner.id}::uuid, ${pgTextArray(programs)}::text[], ${pgIntArray([2, 4])}::smallint[])
      returning programs, advertised_weekdays`);
    expect(row).toEqual({ programs, advertised_weekdays: [2, 4] });
    const [empty] = await sqlAs<{ programs: string[] }>(a.owner.id, "aal2", sql`
      insert into app.academies (organization_id, name_en, category, created_by, programs, advertised_weekdays)
      values (${a.orgId}::uuid, 'Empty Array Academy', 'other', ${a.owner.id}::uuid, ${pgTextArray([])}::text[], ${pgIntArray([])}::smallint[])
      returning programs`);
    expect(empty!.programs).toEqual([]);
  });
});

describe("tenant isolation", () => {
  it("another organization's owner sees nothing and cannot attach contacts or sources", async () => {
    const [ac] = await insertAcademy(a.owner.id, a.orgId, "Isolated Academy");
    expect(await sqlAs(b.owner.id, "aal2", sql`select id from app.academies where id = ${ac!.id}::uuid`)).toEqual([]);
    // Composite FK: an org-B row cannot reference an org-A academy.
    await expectSqlState(
      sqlAs(b.owner.id, "aal2", sql`insert into app.academy_contacts (organization_id, academy_id, full_name, role, phone)
                                    values (${b.orgId}::uuid, ${ac!.id}::uuid, 'Cross Org', 'manager', '+971500000002')`),
      "23503",
    );
    // RLS: writing into org A from org B is refused.
    await expectSqlState(
      sqlAs(b.owner.id, "aal2", sql`insert into app.academy_contacts (organization_id, academy_id, full_name, role, phone)
                                    values (${a.orgId}::uuid, ${ac!.id}::uuid, 'Cross Org', 'manager', '+971500000002')`),
      "42501",
    );
  });
});

describe("verification sources", () => {
  it("persist with outcome and date; checked sources need a date; app cannot edit them", async () => {
    const [ac] = await insertAcademy(a.owner.id, a.orgId, "Sourced Academy");
    await sqlAs(a.owner.id, "aal2", sql`
      insert into app.academy_verification_sources (organization_id, academy_id, source_type, url, checked_on, outcome, summary, created_by)
      values (${a.orgId}::uuid, ${ac!.id}::uuid, 'official_website', 'https://example.com', '2026-11-29', 'confirmed', 'Phone confirmed', ${a.owner.id}::uuid)`);
    const [s] = await sqlAs<{ outcome: string; checked_on: string }>(a.members.auditor!.id, "aal2",
      sql`select outcome, checked_on::text from app.academy_verification_sources where academy_id = ${ac!.id}::uuid`);
    expect(s).toEqual({ outcome: "confirmed", checked_on: "2026-11-29" });
    await expectSqlState(sqlAs(a.owner.id, "aal2", sql`
      insert into app.academy_verification_sources (organization_id, academy_id, source_type, outcome, summary, created_by)
      values (${a.orgId}::uuid, ${ac!.id}::uuid, 'other', 'confirmed', 'No date given', ${a.owner.id}::uuid)`), "23514");
    await expectSqlState(sqlAs(a.owner.id, "aal2", sql`update app.academy_verification_sources set outcome = 'not_found'`), "42501");
  });
});

describe("research import (docs/research/academies.preliminary.json)", () => {
  it("is idempotent, inherits is_demo from the organization and never creates bookings", async () => {
    const file = researchFile.parse(JSON.parse(readFileSync("docs/research/academies.preliminary.json", "utf8")));
    const [{ slug }] = (await admin`select slug from app.organizations where id = ${b.orgId}`) as unknown as [{ slug: string }];
    await admin`update app.organizations set is_demo = true where id = ${b.orgId}`;
    const bookingsBefore = await admin`select count(*)::int as n from app.bookings where organization_id = ${b.orgId}`;

    const first = await applyAcademyResearch(admin, slug, file);
    expect(first.created).toHaveLength(file.academies.length);
    expect(first.sourcesAdded).toBe(file.academies.reduce((n, x) => n + x.sources.length, 0));

    const second = await applyAcademyResearch(admin, slug, file);
    expect(second.created).toEqual([]);
    expect(second.existing).toHaveLength(file.academies.length);
    expect(second.sourcesAdded).toBe(0);

    const [demo] = await admin`select bool_and(is_demo) as all_demo, count(*)::int as n from app.academies
                               where organization_id = ${b.orgId} and name_en <> 'Unique Name Academy'`;
    expect(demo).toEqual({ all_demo: true, n: file.academies.length });
    const bookingsAfter = await admin`select count(*)::int as n from app.bookings where organization_id = ${b.orgId}`;
    expect(bookingsAfter).toEqual(bookingsBefore);
    const [psg] = await admin`select advertised_weekdays, relationship_status from app.academies
                              where organization_id = ${b.orgId} and name_en = 'PSG Academy UAE'`;
    expect(psg).toEqual({ advertised_weekdays: [2, 4], relationship_status: "venue_associated" });
  });
});
