import { NextResponse, type NextRequest } from "next/server";
import { handle } from "@/lib/api/handler";
import { listConversations } from "@/modules/intelligence/server/agent";

export async function GET(request: NextRequest) {
  return handle(request, "dashboard.access", async ({ actor }) =>
    NextResponse.json({ conversations: await listConversations(actor) }, { headers: { "cache-control": "no-store" } }));
}
