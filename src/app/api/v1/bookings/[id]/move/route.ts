import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, parseJson } from "@/lib/api/handler";
import { json, problem } from "@/lib/api/problem";
import { moveBody } from "@/modules/bookings/schemas";
import { moveBooking } from "@/modules/bookings/server/service";

export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(request, "bookings.modify", async ({ actor }) => {
    const id = z.uuid().safeParse((await ctx.params).id);
    if (!id.success) return problem({ status: 404, code: "NOT_FOUND", title: "Not found." });
    const body = await parseJson(request, moveBody);
    if ("response" in body) return body.response;
    return json({ data: await moveBooking(actor, id.data, body.data.start, body.data.end, body.data.reason) }, 201);
  });
}
