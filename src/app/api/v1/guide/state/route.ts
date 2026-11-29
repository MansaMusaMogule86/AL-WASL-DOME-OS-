import type { NextRequest } from "next/server";
import { handle } from "@/lib/api/handler";
import { json } from "@/lib/api/problem";
import { getMyGuideState } from "@/modules/guide/server/queries";

export async function GET(request: NextRequest) {
  return handle(request, "dashboard.access", async ({ actor }) => {
    const state = await getMyGuideState(actor);
    return json({ data: state });
  });
}
