import type { NextRequest } from "next/server";
import { handle, idempotencyKey, parseJson, parseQuery } from "@/lib/api/handler";
import { json } from "@/lib/api/problem";
import { createBookingBody, listBookingsQuery } from "@/modules/bookings/schemas";
import { createBooking, listBookings } from "@/modules/bookings/server/service";

export async function GET(request: NextRequest) {
  return handle(request, "bookings.read", async ({ actor }) => {
    const q = parseQuery(request, listBookingsQuery);
    if ("response" in q) return q.response;
    return json({ data: await listBookings(actor, q.data) });
  });
}

export async function POST(request: NextRequest) {
  return handle(request, "bookings.create", async ({ actor }) => {
    const key = idempotencyKey(request);
    if ("response" in key) return key.response;
    const body = await parseJson(request, createBookingBody);
    if ("response" in body) return body.response;
    const booking = await createBooking(actor, body.data, key.key);
    return json({ data: booking }, 201, { location: `/api/v1/bookings/${booking.id}` });
  });
}
