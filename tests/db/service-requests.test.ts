/** D-061: service requests for parties, events, games and bookings (migration 2560). */
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { at, book, bookingOrg, futureDate } from "./booking-fixtures";
import { admin, expectSqlState, sqlAs } from "./helpers";

const q = <T extends Record<string, unknown> = Record<string, unknown>>(u: string, s: ReturnType<typeof sql>) => sqlAs<T>(u, "aal2", s);

describe("service requests", () => {
  it("catalogue items and free text; staff queue (confirm with quote, decline, deliver); charge once as a sale; organizer only for own game", async () => {
    const B = await bookingOrg(["manager", "receptionist", "operations", "marketing", "organizer"]);
    const rc = B.members.receptionist!.id, mg = B.members.manager!.id, mk = B.members.marketing!.id, org = B.members.organizer!.id;
    await admin`update app.organization_settings set vat_registered = true where organization_id = ${B.orgId}`;
    const item = (name: string, price: number, onRequest: boolean, lead: number | null) => q<{ id: string }>(mg, sql`insert into app.products
      (organization_id, kind, name_en, price_minor, requestable, price_on_request, lead_time_hours, created_by)
      values (${B.orgId}::uuid, 'service', ${name}, ${price}, true, ${onRequest}, ${lead}::int, ${mg}::uuid) returning id`);
    const [speaker] = await item("DEMO Speaker", 25000, false, null);
    const [dj] = await item("DEMO DJ", 0, true, null);
    const [cake] = await item("DEMO Cake", 30000, false, 48);
    await expectSqlState(q(mg, sql`insert into app.products (organization_id, kind, name_en, price_minor, track_stock, created_by)
      values (${B.orgId}::uuid, 'service', 'DEMO Bad', 1, true, ${mg}::uuid)`), "23514");

    const d = futureDate(33);
    const bk = await book(rc, { resource: B.resources["PITCH-1"]!, start: at(d, "15:00"), end: at(d, "16:00") });   // AED 200
    const [party] = await admin`insert into app.parties (organization_id, resource_id, booking_id, starts_at, ends_at, host_name, guests_expected, created_by)
      values (${B.orgId}, ${B.resources["PITCH-1"]!}, ${bk}, ${at(d, "15:00")}, ${at(d, "16:00")}, 'DEMO Host', 20, ${mg}) returning id`;
    const req = (u: string, kind: string, target: string, product: string | null, name: string | null, qty = 1) =>
      q<{ id: string }>(u, sql`select app.request_service(${B.orgId}::uuid, ${kind}, ${target}::uuid, ${product}::uuid, ${name}, ${qty}, 'DEMO note') as id`);
    await expectSqlState(req(mk, "party", party!.id, speaker!.id, null), "42501");          // marketing cannot record requests
    const [r1] = await req(rc, "party", party!.id, speaker!.id, null, 2);
    const [r2] = await req(rc, "party", party!.id, dj!.id, null);
    const [r3] = await req(rc, "party", party!.id, null, "DEMO Extra chairs", 10);            // free text
    const rows = await admin`select id, item_name, unit_price_minor, source, needed_at from app.service_requests where party_id = ${party!.id} order by created_at`;
    expect(rows.map((r) => [r.item_name, r.unit_price_minor])).toEqual([["DEMO Speaker", "25000"], ["DEMO DJ", null], ["DEMO Extra chairs", null]]);
    expect(new Date(rows[0]!.needed_at as string).toISOString()).toBe(at(d, "15:00").toISOString());

    // the cake needs 48 h notice: a party tomorrow morning is too late
    const soon = futureDate(1);
    const bk2 = await book(rc, { resource: B.resources["PITCH-2"]!, start: at(soon, "10:00"), end: at(soon, "11:00") });
    if (at(soon, "10:00").getTime() - Date.now() < 48 * 3600_000) await expectSqlState(req(rc, "booking", bk2, cake!.id, null), "AW110");

    const upd = (u: string, id: string, status: string, note: string | null = null, price: number | null = null) =>
      q(u, sql`select app.update_service_request(${id}::uuid, ${status}, ${note}, ${price}::bigint)`);
    await expectSqlState(upd(rc, r1!.id, "delivered"), "AW020");                               // must be confirmed first
    await upd(rc, r1!.id, "confirmed");
    await upd(rc, r2!.id, "confirmed", "DEMO 2-hour set", 80000);                             // quoted
    await expectSqlState(upd(rc, r3!.id, "declined", ""), "AW024");
    await upd(rc, r3!.id, "declined", "DEMO no chairs that day");
    await upd(rc, r1!.id, "delivered");

    const charge = (u: string, id: string) => q<{ id: string }>(u, sql`select app.charge_service_request(${id}::uuid, 'card_terminal', null) as id`);
    await expectSqlState(charge(B.members.operations!.id, r1!.id), "42501");
    const [s1] = await charge(rc, r1!.id);
    const [sale] = await admin`select total_minor, vat_minor, booking_id from app.pos_sales where id = ${s1!.id}`;
    expect([Number(sale!.total_minor), Number(sale!.vat_minor), sale!.booking_id]).toEqual([50000, 2381, bk]);
    expect((await admin`select amount_minor from app.payments where sale_id = ${s1!.id}`)[0]!.amount_minor).toBe("50000");
    await expectSqlState(charge(rc, r1!.id), "23505");
    await expectSqlState(charge(rc, r3!.id), "AW020");
    await expectSqlState(upd(rc, r1!.id, "cancelled"), "AW020");
    expect((await admin`select price_total_minor from app.bookings where id = ${bk}`)[0]!.price_total_minor).toBe("20000");   // booking untouched
    await expectSqlState(admin`delete from app.service_requests where id = ${r2!.id}`, "AW070");

    // organizer: own game only, catalogue items only, may cancel while requested
    const gb = await book(rc, { resource: B.resources["PITCH-3"]!, start: at(d, "20:00"), end: at(d, "21:00") });
    const [game] = await admin`insert into app.games (organization_id, resource_id, booking_id, title, starts_at, ends_at, capacity, organizer_user_id, created_by)
      values (${B.orgId}, ${B.resources["PITCH-3"]!}, ${gb}, 'DEMO Friday 5s', ${at(d, "20:00")}, ${at(d, "21:00")}, 10, ${org}, ${mg}) returning id`;
    await expectSqlState(req(org, "party", party!.id, speaker!.id, null), "42501");
    await expectSqlState(req(org, "game", game!.id, null, "DEMO free text"), "22023");
    const [og] = await req(org, "game", game!.id, speaker!.id, null);
    expect((await admin`select source from app.service_requests where id = ${og!.id}`)[0]!.source).toBe("organizer");
    expect(await q(org, sql`select id from app.service_requests where organization_id = ${B.orgId}::uuid`)).toHaveLength(1);   // sees only own
    await upd(org, og!.id, "cancelled");
    await expectSqlState(upd(org, r2!.id, "cancelled"), "42501");
  });
});
