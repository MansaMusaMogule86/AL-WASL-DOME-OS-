import "server-only";
import { sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";
import {
  isCategory,
  NOTIFICATION_CATEGORIES,
  type NotificationCategory,
  type NotificationItem,
  type NotificationSeverity,
} from "../catalogue";
import type { ListQuery, markSchema } from "../schemas";

export { listQuerySchema, markSchema, PAGE_SIZE, preferenceSchema } from "../schemas";

/**
 * Reads and read-state changes for the current user's own notifications. RLS already restricts every statement to
 * rows where recipient = current user and they are an aal2 member; the explicit filters below keep queries on the
 * active organization and on the inbox indexes.
 */
type Row = Record<string, unknown>;
const run = (actor: StaffActor, q: SQL) =>
  asCurrentUser(actor.claims, async (tx) => (await tx.execute(q)) as unknown as Row[]);

function mapItem(r: Row): NotificationItem {
  const params = typeof r.params === "string" ? (JSON.parse(r.params) as Record<string, unknown>) : (r.params as Record<string, unknown>);
  return {
    id: String(r.id),
    category: (isCategory(r.category) ? r.category : "system") as NotificationCategory,
    kind: String(r.kind),
    severity: String(r.severity) as NotificationSeverity,
    params: params ?? {},
    linkPath: r.link_path == null ? null : String(r.link_path),
    readAt: r.read_at == null ? null : new Date(String(r.read_at)).toISOString(),
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

export const cursorOf = (n: NotificationItem) => `${n.createdAt}_${n.id}`;

export async function listNotifications(actor: StaffActor, q: ListQuery) {
  const org = actor.organization.organizationId;
  const [beforeAt, beforeId] = q.before ? [q.before.slice(0, q.before.lastIndexOf("_")), q.before.slice(q.before.lastIndexOf("_") + 1)] : [null, null];
  const rows = await run(actor, sql`
    select id, category, kind, severity, params, link_path, read_at, created_at
      from app.notifications
     where organization_id = ${org}::uuid and recipient_user_id = ${actor.userId}::uuid
       ${q.filter === "unread" ? sql`and read_at is null` : sql``}
       ${q.category ? sql`and category = ${q.category}` : sql``}
       ${beforeAt ? sql`and (created_at, id) < (${beforeAt}::timestamptz, ${beforeId}::uuid)` : sql``}
     order by created_at desc, id desc
     limit ${q.limit + 1}`);
  const items = rows.slice(0, q.limit).map(mapItem);
  return { items, hasMore: rows.length > q.limit, next: rows.length > q.limit ? cursorOf(items.at(-1)!) : null };
}

export async function countUnread(actor: StaffActor): Promise<number> {
  const [r] = await run(actor, sql`
    select count(*)::int as n from app.notifications
     where organization_id = ${actor.organization.organizationId}::uuid
       and recipient_user_id = ${actor.userId}::uuid and read_at is null`);
  return Number(r?.n ?? 0);
}

/** Marks the given (or all) notifications read/unread. Returns how many rows changed. */
export async function markNotifications(actor: StaffActor, input: z.infer<typeof markSchema>): Promise<number> {
  const org = actor.organization.organizationId;
  const rows = await run(actor, sql`
    update app.notifications
       set read_at = ${input.read ? sql`now()` : sql`null`}
     where organization_id = ${org}::uuid and recipient_user_id = ${actor.userId}::uuid
       and ${input.read ? sql`read_at is null` : sql`read_at is not null`}
       ${input.ids ? sql`and id = any(${`{${input.ids.join(",")}}`}::uuid[])` : sql``}
    returning id`);
  return rows.length;
}

export async function getPreferences(actor: StaffActor): Promise<Record<NotificationCategory, boolean>> {
  const rows = await run(actor, sql`
    select category, enabled from app.notification_preferences
     where organization_id = ${actor.organization.organizationId}::uuid and user_id = ${actor.userId}::uuid
       and channel = 'in_app'`);
  const prefs = Object.fromEntries(NOTIFICATION_CATEGORIES.map((c) => [c, true])) as Record<NotificationCategory, boolean>;
  for (const r of rows) if (isCategory(r.category)) prefs[r.category] = Boolean(r.enabled);
  return prefs;
}

export async function setPreference(actor: StaffActor, category: NotificationCategory, enabled: boolean) {
  await run(actor, sql`
    insert into app.notification_preferences (organization_id, user_id, category, channel, enabled)
    values (${actor.organization.organizationId}::uuid, ${actor.userId}::uuid, ${category}, 'in_app', ${enabled})
    on conflict (organization_id, user_id, category, channel) do update set enabled = excluded.enabled`);
}
