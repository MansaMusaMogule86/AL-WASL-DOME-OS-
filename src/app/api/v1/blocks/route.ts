import type { NextRequest } from "next/server";
import { handle, idempotencyKey, parseJson } from "@/lib/api/handler";
import { json } from "@/lib/api/problem";
import { createBlockBody } from "@/modules/bookings/schemas";
import { createBlock } from "@/modules/bookings/server/service";

export async function POST(request: NextRequest) {
  return handle(request, "operations.blocks", async ({ actor }) => {
    const key = idempotencyKey(request);
    if ("response" in key) return key.response;
    const body = await parseJson(request, createBlockBody);
    if ("response" in body) return body.response;
    return json({ data: await createBlock(actor, body.data, key.key) }, 201);
  });
}
