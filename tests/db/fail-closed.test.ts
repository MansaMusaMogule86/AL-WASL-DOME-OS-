import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { organizations } from "@/db/schema";
import { appDb, appSql, asUser, createOrg, createUser, expectSqlState } from "./helpers";

describe("app_server fails closed (D-020)", () => {
  it("cannot read any app table without withRls()", async () => {
    await expectSqlState(appSql`select * from app.organizations`, "42501");
    await expectSqlState(appSql`select * from app.audit_logs`, "42501");
    await expectSqlState(appDb.select().from(organizations), "42501");
  });

  it("cannot call privileged bootstrap even inside withRls()", async () => {
    const u = await createUser();
    await expectSqlState(
      asUser(u.id, "aal2", (tx) =>
        tx.execute(sql`select app_private.bootstrap_organization('x-org','x','x','x',${u.id}::uuid,false)`),
      ),
      "42501",
    );
  });

  it("resets role and claims after the transaction", async () => {
    const u = await createUser();
    await createOrg(u.id);
    await asUser(u.id, "aal2", (tx) => tx.select().from(organizations));
    const [row] = await appSql`select current_user as role,
      coalesce(nullif(current_setting('request.jwt.claims', true), ''), '<none>') as claims`;
    expect(row).toEqual({ role: "app_server", claims: "<none>" });
  });

  it("rejects malformed claims before touching the database", async () => {
    await expect(asUser("not-a-uuid", "aal2", async () => 1)).rejects.toThrow(/UUID/);
  });

  it("anonymous (no claims) authenticated session sees nothing", async () => {
    const u = await createUser();
    await createOrg(u.id);
    const rows = await appDb.transaction(async (tx) => {
      await tx.execute(sql`set local role authenticated`);
      return tx.select().from(organizations);
    });
    expect(rows).toHaveLength(0);
  });
});
