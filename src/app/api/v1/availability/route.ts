import type { NextRequest } from "next/server";
import { handle, parseQuery } from "@/lib/api/handler";
import { json } from "@/lib/api/problem";
import { availabilityQuery } from "@/modules/bookings/schemas";
import { getAvailability } from "@/modules/bookings/server/service";

export async function GET(request: NextRequest) {
  return handle(request, "bookings.read", async ({ actor }) => {
    const q = parseQuery(request, availabilityQuery);
    if ("response" in q) return q.response;
    return json({ data: await getAvailability(actor, q.data), timeZone: "Asia/Dubai" });
  });
}
