import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api/handler";
import { json, problem } from "@/lib/api/problem";
import { getBooking } from "@/modules/bookings/server/service";

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(request, "bookings.read", async ({ actor }) => {
    const id = z.uuid().safeParse((await ctx.params).id);
    if (!id.success) return problem({ status: 404, code: "NOT_FOUND", title: "Not found." });
    const booking = await getBooking(actor, id.data);
    return booking ? json({ data: booking }) : problem({ status: 404, code: "NOT_FOUND", title: "Not found." });
  });
}
