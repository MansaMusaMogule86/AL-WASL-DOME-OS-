import { sql as dsql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { applyFacilityConfig, demoFacilityConfig, facilityConfigSchema } from "@/modules/facilities/config";
import { at, futureDate } from "./booking-fixtures";
import { admin, addMember, createUser, expectSqlState, orgWithRoles, sqlAs } from "./helpers";

describe("facility configuration import (D-034)", () => {
  it("imports the DEMO layout in one transaction and the engine books on it", async () => {
    const o = await orgWithRoles(["receptionist"], "cfg");
    const [{ slug }] = (await admin`select slug from app.organizations where id = ${o.orgId}`) as unknown as [{ slug: string }];
    const result = await applyFacilityConfig(admin, facilityConfigSchema.parse(demoFacilityConfig(slug)));
    expect(result).toMatchObject({ units: 6, resources: 7 }); // 3 indoor + 2 outdoor + party; + Full Dome
    const [counts] = await admin`
      select (select count(*)::int from app.facility_resource_mappings where organization_id = ${o.orgId}) as mappings,
             (select count(*)::int from app.operating_hours where organization_id = ${o.orgId}) as hours,
             (select count(*)::int from app.pricing_rules where organization_id = ${o.orgId} and is_demo) as prices,
             (select bool_and(is_demo) from app.facility_resources where organization_id = ${o.orgId}) as all_demo`;
    expect(counts).toEqual({ mappings: 9, hours: 7, prices: 18, all_demo: true });

    const [r] = await admin`select id from app.facility_resources where organization_id = ${o.orgId} and code = 'FULL-DOME'`;
    const d = futureDate(15);
    const [b] = await sqlAs<{ id: string }>(
      o.members.receptionist!.id, "aal2",
      dsql`select app.create_booking(${r!.id as string}::uuid, ${at(d, "20:00").toISOString()}::timestamptz,
                                     ${at(d, "21:00").toISOString()}::timestamptz) as id`,
    );
    const [bk] = await admin`select price_total_minor from app.bookings where id = ${b!.id}`;
    expect(bk!.price_total_minor).toBe("90000"); // 2 peak slots × DEMO 45 000
  });

  it("refuses to import twice (nothing duplicated)", async () => {
    const owner = await createUser("cfg2");
    const [org] = await admin`select app_private.bootstrap_organization('cfg-twice-' || substr(md5(random()::text),1,6),
                               'TEST', 'TEST', 'اختبار', ${owner.id}, true) as id`;
    const [{ slug }] = (await admin`select slug from app.organizations where id = ${org!.id}`) as unknown as [{ slug: string }];
    const cfg = facilityConfigSchema.parse(demoFacilityConfig(slug));
    await applyFacilityConfig(admin, cfg);
    await expect(applyFacilityConfig(admin, cfg)).rejects.toThrow(/already has facilities/);
    const [n] = await admin`select count(*)::int as n from app.physical_units where organization_id = ${org!.id}`;
    expect(n!.n).toBe(6);
  });

  it("real (non-demo) configurations require sign-off and explicit prices", () => {
    const real = { ...demoFacilityConfig("test-org"), isDemo: false };
    const res = facilityConfigSchema.safeParse(real);
    expect(res.success).toBe(false);
    expect(res.error!.issues.map((i) => i.path.join("."))).toContain("confirmedBy");
    const priced = { ...real, confirmedBy: "Facility manager", confirmedOn: "2026-12-01" };
    expect(facilityConfigSchema.safeParse(priced).success).toBe(true);
    const nullPrice = structuredClone(priced) as unknown as { pricing: { pricePerSlotMinor: unknown }[] };
    nullPrice.pricing[0]!.pricePerSlotMinor = null;
    expect(facilityConfigSchema.safeParse(nullPrice).success).toBe(false);
  });

  it("app users cannot create demo configuration rows", async () => {
    const o = await orgWithRoles(["manager"], "cfg4");
    const u = await createUser("cfg4b");
    await addMember(o.orgId, u.id, "operations");
    const [v] = await admin`insert into app.venues (organization_id, name_en, name_ar) values (${o.orgId}, 'TEST venue', 'فرع') returning id`;
    await expectSqlState(
      sqlAs(u.id, "aal2", dsql`insert into app.physical_units (organization_id, venue_id, code, name_en, name_ar, is_demo)
                               values (${o.orgId}::uuid, ${v!.id as string}::uuid, 'X-1', 'x', 'x', true)`),
      "42501",
    );
  });
});
