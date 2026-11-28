import type { NextRequest } from "next/server";
import { handle, parseJson } from "@/lib/api/handler";
import { json } from "@/lib/api/problem";
import { recurringBody } from "@/modules/bookings/schemas";
import { createRecurring } from "@/modules/bookings/server/service";

export async function POST(request: NextRequest) {
  return handle(request, "bookings.recurring", async ({ actor }) => {
    const body = await parseJson(request, recurringBody);
    if ("response" in body) return body.response;
    return json({ data: await createRecurring(actor, body.data) }, 201);
  });
}
