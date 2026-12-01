/** D-062: Al Wasl Intelligence storage (migration 2570): private transcripts, immutable tool log, one-shot proposals. */
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { bookingOrg } from "./booking-fixtures";
import { admin, expectSqlState, sqlAs } from "./helpers";

const q = <T extends Record<string, unknown> = Record<string, unknown>>(u: string, s: ReturnType<typeof sql>) => sqlAs<T>(u, "aal2", s);

describe("intelligence", () => {
  it("conversations are private and append-only; tool log is immutable; proposals decide once and are audited", async () => {
    const B = await bookingOrg(["manager", "receptionist", "auditor"]);
    const mg = B.members.manager!.id, rc = B.members.receptionist!.id, au = B.members.auditor!.id;
    const [c] = await q<{ id: string }>(mg, sql`insert into app.ai_conversations (organization_id, user_id, title, messages)
      values (${B.orgId}::uuid, ${mg}::uuid, 'DEMO chat', '[{"role":"user","content":"hi"}]'::jsonb) returning id`);
    // somebody else's conversation: cannot create, cannot see
    await expectSqlState(q(rc, sql`insert into app.ai_conversations (organization_id, user_id, title) values (${B.orgId}::uuid, ${mg}::uuid, 'x')`), "42501");
    expect(await q(rc, sql`select id from app.ai_conversations where id = ${c!.id}::uuid`)).toEqual([]);
    expect(await q(au, sql`select id from app.ai_conversations where id = ${c!.id}::uuid`)).toEqual([]);
    // append ok, rewrite refused
    await q(mg, sql`update app.ai_conversations set messages = messages || '[{"role":"assistant","content":"hello"}]'::jsonb where id = ${c!.id}::uuid`);
    await expectSqlState(q(mg, sql`update app.ai_conversations set messages = '[]'::jsonb where id = ${c!.id}::uuid`), "AW070");
    await expectSqlState(q(mg, sql`update app.ai_conversations set messages = '[{"role":"user","content":"edited"},{"role":"assistant","content":"x"}]'::jsonb where id = ${c!.id}::uuid`), "AW070");

    await q(mg, sql`insert into app.ai_tool_executions (organization_id, user_id, conversation_id, tool, kind, args, ok, latency_ms)
      values (${B.orgId}::uuid, ${mg}::uuid, ${c!.id}::uuid, 'search_customers', 'read', '{}'::jsonb, true, 12)`);
    await expectSqlState(q(mg, sql`insert into app.ai_tool_executions (organization_id, user_id, tool, kind, args, ok, latency_ms)
      values (${B.orgId}::uuid, ${rc}::uuid, 'x_tool', 'read', '{}'::jsonb, true, 1)`), "42501");
    await expectSqlState(admin`update app.ai_tool_executions set ok = false where conversation_id = ${c!.id}`, "AW070");
    expect((await q(au, sql`select tool from app.ai_tool_executions where conversation_id = ${c!.id}::uuid`)).length).toBe(1);   // audit.read sees the log
    expect(await q(rc, sql`select tool from app.ai_tool_executions where conversation_id = ${c!.id}::uuid`)).toEqual([]);

    const [p] = await q<{ id: string }>(mg, sql`insert into app.ai_action_proposals (organization_id, user_id, conversation_id, tool, args, summary)
      values (${B.orgId}::uuid, ${mg}::uuid, ${c!.id}::uuid, 'create_customer', '{"full_name":"DEMO A"}'::jsonb, '{"title":"Add customer","changes":[],"warnings":[]}'::jsonb) returning id`);
    await expectSqlState(q(mg, sql`update app.ai_action_proposals set args = '{}'::jsonb where id = ${p!.id}::uuid`), "42501");   // no column grant
    expect(await q(rc, sql`update app.ai_action_proposals set status = 'rejected', decided_at = now() where id = ${p!.id}::uuid returning id`)).toEqual([]);
    await expectSqlState(q(mg, sql`update app.ai_action_proposals set status = 'confirmed' where id = ${p!.id}::uuid`), "23514");   // decided_at required
    await q(mg, sql`update app.ai_action_proposals set status = 'confirmed', result = '{"message":"ok"}'::jsonb, decided_at = now() where id = ${p!.id}::uuid`);
    await expectSqlState(q(mg, sql`update app.ai_action_proposals set status = 'rejected' where id = ${p!.id}::uuid`), "AW070");
    const audit = await admin`select action from app.audit_logs where entity_type = 'ai_action_proposals' and entity_id = ${p!.id} order by occurred_at`;
    expect(audit.length).toBe(2);
  });
});
