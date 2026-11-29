import type { NextRequest } from "next/server";
import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/problem";
import { businessDateOf } from "@/lib/dates";
import { getCalendarSnapshot, safeBusinessDate } from "@/modules/dashboard/server/executive";

/**
 * GET /api/v1/dashboard/calendar?date=YYYY-MM-DD&view=day|week
 * Authoritative live calendar snapshot backed by the central booking engine (bookings.read).
 */
export async function GET(request: NextRequest) {
  return handle(request, "bookings.read", async ({ actor }) => {
    const sp = request.nextUrl.searchParams;
    const date = safeBusinessDate(sp.get("date") ?? undefined, businessDateOf(new Date()));
    const view = sp.get("view") === "week" ? "week" : "day";
    const snapshot = await getCalendarSnapshot(actor, date, view);
    return json({ data: snapshot });
  });
}
