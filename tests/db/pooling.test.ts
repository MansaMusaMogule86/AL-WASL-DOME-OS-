/**
 * R-23: withRls() under connection pooling. Transactions from many users share a
 * small number of server connections (postgres.js pool, and — when
 * TEST_APP_DATABASE_URL points at Supavisor — the transaction-mode pooler).
 * Identity (role + claims) must never leak between transactions.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";
import { inject } from "vitest";
import { withRls } from "@/db/rls";
import * as schema from "@/db/schema";
import { createOrg, createUser } from "./helpers";

// Deliberately tiny pool so many transactions reuse the same connections.
// Same options as src/db/client.ts.
const client = postgres(inject("appUrl"), { max: 3, prepare: false, max_pipeline: 1, onnotice: () => {} });
const db = drizzle(client, { schema });
afterAll(() => client.end());

describe("identity isolation under pooling (R-23)", () => {
  it("200 interleaved transactions for 20 users each see only their own identity", async () => {
    const users = await Promise.all(Array.from({ length: 20 }, () => createUser("pool")));
    await Promise.all(users.map((u) => createOrg(u.id, "pool")));

    const results = await Promise.all(
      Array.from({ length: 200 }, async (_, i) => {
        const u = users[i % users.length]!;
        return withRls(db, { claims: { sub: u.id, aal: "aal2" }, requestId: randomUUID() }, async (tx) => {
          // Yield inside the transaction so others interleave on the pool.
          await tx.execute(sql`select pg_sleep(0.005)`);
          const [row] = (await tx.execute(sql`
            select app_private.current_user_id()::text as me,
                   current_user as role,
                   coalesce(host(inet_client_addr()), 'local') as client_addr,
                   (select count(*) from app.organizations)::int as orgs,
                   (select array_agg(user_id::text) from app.organization_members) as members
          `)) as unknown as {
            me: string;
            role: string;
            client_addr: string;
            orgs: number;
            members: string[] | null;
          }[];
          return { expected: u.id, ...row! };
        });
      }),
    );

    // When set, proves every transaction really arrived through the pooler.
    const expectedAddr = process.env.TEST_EXPECT_CLIENT_ADDR;
    for (const r of results) {
      if (expectedAddr) expect(r.client_addr).toBe(expectedAddr);
      expect(r.me).toBe(r.expected);
      expect(r.role).toBe("authenticated");
      // Each user owns exactly one organization and sees only its own membership row.
      expect(r.orgs).toBe(1);
      expect(r.members).toEqual([r.expected]);
    }
  });

  it("no role or claims survive on pooled connections after transactions", async () => {
    const u = await createUser("pool-after");
    for (let i = 0; i < 10; i++) {
      await withRls(db, { claims: { sub: u.id, aal: "aal2" }, requestId: randomUUID() }, (tx) =>
        tx.execute(sql`select 1`),
      );
    }
    const rows = await Promise.all(
      Array.from({ length: 6 }, () =>
        client`select current_user as role,
                      coalesce(nullif(current_setting('request.jwt.claims', true), ''), '<none>') as claims`,
      ),
    );
    for (const r of rows.flat()) {
      expect(r.claims).toBe("<none>");
      expect(r.role).not.toBe("authenticated");
    }
  });
});
