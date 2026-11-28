/**
 * Phase 02 AC: race test ≥ 100 concurrent attempts with 0 overlaps.
 * 4 rounds × 60 simultaneous create_booking calls for the same hour, mixed across
 * PITCH-1/2/3 and FULL-DOME, from two receptionists, over a 40-connection pool.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inject } from "vitest";
import { withRls } from "@/db/rls";
import * as schema from "@/db/schema";
import { addDays } from "@/lib/dates";
import { at, bookingOrg, futureDate, overlapCount, type Venue } from "./booking-fixtures";
import { addMember, createUser } from "./helpers";

const client = postgres(inject("appUrl"), { max: 40, prepare: false, max_pipeline: 1, onnotice: () => {} });
const db = drizzle(client, { schema });
afterAll(() => client.end());

let V: Venue;
let staff: string[];

beforeAll(async () => {
  V = await bookingOrg(["receptionist"]);
  const second = await createUser("race-recep");
  await addMember(V.orgId, second.id, "receptionist");
  staff = [V.members.receptionist!.id, second.id];
});

describe("concurrent booking race (Phase 02 AC)", () => {
  it("240 simultaneous attempts over 4 hours: valid winners only, 0 overlapping allocations", async () => {
    const codes = ["PITCH-1", "PITCH-2", "PITCH-3", "FULL-DOME"] as const;
    const d = addDays(futureDate(25), 0);
    const summary: string[] = [];
    let attempts = 0;

    for (const hour of ["10:00", "12:00", "14:00", "16:00"]) {
      const [h, m] = hour.split(":").map(Number) as [number, number];
      const endHour = `${String(h + 1).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
      const outcomes = await Promise.all(
        Array.from({ length: 60 }, async (_, i) => {
          const code = codes[i % codes.length]!;
          attempts++;
          try {
            await withRls(db, { claims: { sub: staff[i % 2]!, aal: "aal2" }, requestId: randomUUID() }, (tx) =>
              tx.execute(sql`select app.create_booking(${V.resources[code]!}::uuid,
                               ${at(d, hour).toISOString()}::timestamptz, ${at(d, endHour).toISOString()}::timestamptz)`),
            );
            return { code, ok: true as const };
          } catch (e) {
            const err = e as { code?: string; cause?: { code?: string } };
            return { code, ok: false as const, sqlstate: err.cause?.code ?? err.code };
          }
        }),
      );
      const winners = outcomes.filter((o) => o.ok).map((o) => o.code).sort();
      const rejectionCodes = new Set(outcomes.filter((o) => !o.ok).map((o) => (o as { sqlstate?: string }).sqlstate));
      // Either the full dome alone, or at most one booking per pitch (never both).
      const valid =
        (winners.length === 1 && winners[0] === "FULL-DOME") ||
        (winners.length >= 1 && winners.length <= 3 && !winners.includes("FULL-DOME") && new Set(winners).size === winners.length);
      expect({ hour, winners, valid }).toEqual({ hour, winners, valid: true });
      // Every loser was rejected by the exclusion constraint, nothing else.
      expect([...rejectionCodes]).toEqual(["23P01"]);
      summary.push(`${hour}: ${winners.join("+")}`);
    }

    expect(attempts).toBe(240);
    expect(await overlapCount(V.orgId)).toBe(0);
    console.info(`race winners → ${summary.join(" | ")}`);
  });
});
