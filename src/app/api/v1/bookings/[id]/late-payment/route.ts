import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle, parseJson } from "@/lib/api/handler";
import { json, problem } from "@/lib/api/problem";
import { latePaymentBody } from "@/modules/bookings/schemas";
import { confirmLatePayment } from "@/modules/bookings/server/service";

/** Back-office / payment-flow endpoint: confirm a payment that arrived after the hold expired. */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(request, "bookings.override", async ({ actor }) => {
    const id = z.uuid().safeParse((await ctx.params).id);
    if (!id.success) return problem({ status: 404, code: "NOT_FOUND", title: "Not found." });
    const body = await parseJson(request, latePaymentBody);
    if ("response" in body) return body.response;
    const result = await confirmLatePayment(actor, id.data, body.data.reason);
    return json({ data: result }, result.outcome === "confirmed" ? 200 : 409);
  });
}
