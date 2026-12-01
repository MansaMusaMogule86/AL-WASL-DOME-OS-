import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handle, parseJson } from "@/lib/api/handler";
import { problem } from "@/lib/api/problem";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { decideProposal } from "@/modules/intelligence/server/agent";
import { ToolInputError } from "@/modules/intelligence/server/tools";

/** D-062: a staff member confirms (executes) or rejects a change Al Wasl Intelligence prepared. */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(request, "dashboard.access", async ({ actor }) => {
    const id = z.uuid().safeParse((await ctx.params).id);
    const parsed = await parseJson(request, z.object({ decision: z.enum(["confirm", "reject"]) }));
    if ("response" in parsed) return parsed.response;
    if (!id.success) return problem({ status: 404, code: "NOT_FOUND", title: "Proposal not found." });
    if (!(await checkRateLimit("mutation", actor.userId))) return problem({ status: 429, code: "RATE_LIMITED", title: "Too many requests." });
    try {
      return NextResponse.json(await decideProposal(actor, id.data, parsed.data.decision), { headers: { "cache-control": "no-store" } });
    } catch (e) {
      if (e instanceof ToolInputError) return problem({ status: 404, code: "NOT_FOUND", title: e.message });
      throw e;
    }
  });
}
