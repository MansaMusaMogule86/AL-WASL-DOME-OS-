import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api/handler";
import { problem } from "@/lib/api/problem";
import { getConversation } from "@/modules/intelligence/server/agent";

export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(request, "dashboard.access", async ({ actor }) => {
    const id = z.uuid().safeParse((await ctx.params).id);
    const c = id.success ? await getConversation(actor, id.data) : null;
    if (!c) return problem({ status: 404, code: "NOT_FOUND", title: "Conversation not found." });
    return NextResponse.json(c, { headers: { "cache-control": "no-store" } });
  });
}
