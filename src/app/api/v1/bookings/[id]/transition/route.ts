import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, parseJson } from "@/lib/api/handler";
import { json, problem } from "@/lib/api/problem";
import { transitionBody } from "@/modules/bookings/schemas";
import { transitionBooking } from "@/modules/bookings/server/service";

// The database checks the transition-specific permission (create/cancel/modify).
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(request, "bookings.read", async ({ actor }) => {
    const id = z.uuid().safeParse((await ctx.params).id);
    if (!id.success) return problem({ status: 404, code: "NOT_FOUND", title: "Not found." });
    const body = await parseJson(request, transitionBody);
    if ("response" in body) return body.response;
    return json({ data: await transitionBooking(actor, id.data, body.data.to, body.data.reason) });
  });
}
