import type { NextRequest } from "next/server";
import { handle, parseJson } from "@/lib/api/handler";
import { json } from "@/lib/api/problem";
import { countUnread, markNotifications, markSchema } from "@/modules/notifications/server/queries";

/** Mark own notifications read (default) or unread: `{ ids: [...] }` or `{ all: true }`. */
export async function POST(request: NextRequest) {
  return handle(request, "dashboard.access", async ({ actor }) => {
    const parsed = await parseJson(request, markSchema);
    if ("response" in parsed) return parsed.response;
    const changed = await markNotifications(actor, parsed.data);
    return json({ changed, unreadCount: await countUnread(actor) });
  });
}
