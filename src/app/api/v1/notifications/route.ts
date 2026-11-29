import type { NextRequest } from "next/server";
import { handle, parseQuery } from "@/lib/api/handler";
import { json } from "@/lib/api/problem";
import { countUnread, listNotifications, listQuerySchema } from "@/modules/notifications/server/queries";

/** The signed-in staff member's own notifications (newest first) plus their unread count. */
export async function GET(request: NextRequest) {
  return handle(request, "dashboard.access", async ({ actor }) => {
    const q = parseQuery(request, listQuerySchema);
    if ("response" in q) return q.response;
    const [page, unreadCount] = await Promise.all([listNotifications(actor, q.data), countUnread(actor)]);
    return json({ data: page.items, next: page.next, unreadCount });
  });
}
