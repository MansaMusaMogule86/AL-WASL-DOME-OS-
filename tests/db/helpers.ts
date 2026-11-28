import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { inject } from "vitest";
import { withRls, type Db, type Tx } from "@/db/rls";
import * as schema from "@/db/schema";

/** Privileged connection: test setup ONLY (plays the operator/migration role). */
export const admin = postgres(inject("adminUrl"), { max: 4, onnotice: () => {} });

/** Application connection: app_server, exactly like production. */
export const appSql = postgres(inject("appUrl"), {
  max: 8,
  prepare: false,
  max_pipeline: 1, // same as src/db/client.ts (pooler compatibility)
  onnotice: () => {},
});
export const appDb: Db = drizzle(appSql, { schema });

export type Aal = "aal1" | "aal2";

export function asUser<T>(userId: string, aal: Aal, fn: (tx: Tx) => Promise<T>, auditReason?: string) {
  return withRls(appDb, { claims: { sub: userId, aal }, requestId: `test-${randomUUID()}`, auditReason }, fn);
}

/** Parameterised SQL inside withRls (for functions / statements Drizzle doesn't model). */
export async function sqlAs<T extends Record<string, unknown> = Record<string, unknown>>(
  userId: string,
  aal: Aal,
  query: SQL,
  auditReason?: string,
): Promise<T[]> {
  return asUser(userId, aal, async (tx) => (await tx.execute(query)) as unknown as T[], auditReason);
}

export async function createUser(label = "user"): Promise<{ id: string; email: string }> {
  const id = randomUUID();
  const email = `${label}-${id.slice(0, 8)}@test.invalid`;
  await admin`insert into auth.users (id, email) values (${id}, ${email})`;
  return { id, email };
}

export async function createOrg(ownerId: string, label = "org"): Promise<string> {
  const slug = `${label}-${randomBytes(4).toString("hex")}`.toLowerCase();
  const [row] = await admin`
    select app_private.bootstrap_organization(${slug}, ${`TEST ${label} LLC`}, ${`TEST ${label}`}, ${"اختبار"}, ${ownerId}, true) as id`;
  return row!.id as string;
}

export async function systemRoleId(key: string): Promise<string> {
  const [row] = await admin`select id from app.roles where organization_id is null and key = ${key}`;
  if (!row) throw new Error(`no system role ${key}`);
  return row.id as string;
}

export async function addMember(orgId: string, userId: string, roleKey: string, status = "active") {
  const roleId = await systemRoleId(roleKey);
  const [row] = await admin`
    insert into app.organization_members (organization_id, user_id, role_id, status)
    values (${orgId}, ${userId}, ${roleId}, ${status}) returning id`;
  return row!.id as string;
}

/** Org with an owner plus one member per requested role. */
export async function orgWithRoles(roles: string[], label = "org") {
  const owner = await createUser(`${label}-owner`);
  const orgId = await createOrg(owner.id, label);
  const members: Record<string, { id: string; email: string; memberId: string }> = {};
  for (const role of roles) {
    const u = await createUser(`${label}-${role}`);
    members[role] = { ...u, memberId: await addMember(orgId, u.id, role) };
  }
  return { orgId, owner, members };
}

export function newInviteToken() {
  const token = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(token).digest();
  return { token, hash };
}

/** Expect a promise to reject with a Postgres SQLSTATE. */
export async function expectSqlState(p: Promise<unknown>, code: string) {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; cause?: { code?: string } };
    const actual = err.code ?? err.cause?.code;
    if (actual !== code) {
      throw new Error(`expected SQLSTATE ${code}, got ${actual}: ${(e as Error).message}`);
    }
    return;
  }
  throw new Error(`expected SQLSTATE ${code}, but the statement succeeded`);
}
