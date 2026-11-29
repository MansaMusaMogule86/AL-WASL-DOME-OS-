import type { NextRequest } from "next/server";
import { handle, parseJson } from "@/lib/api/handler";
import { json } from "@/lib/api/problem";
import { upsertProgressSchema, upsertTutorialProgress } from "@/modules/guide/server/queries";

export async function PUT(request: NextRequest) {
  return handle(request, "dashboard.access", async ({ actor }) => {
    const parsed = await parseJson(request, upsertProgressSchema);
    if ("response" in parsed) return parsed.response;
    const record = await upsertTutorialProgress(actor, parsed.data);
    return json({ data: record });
  });
}
