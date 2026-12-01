import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import { handle, parseJson } from "@/lib/api/handler";
import { problem } from "@/lib/api/problem";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { AiNotConfiguredError, chat, ConversationTooLongError } from "@/modules/intelligence/server/agent";
import { ToolInputError } from "@/modules/intelligence/server/tools";

export const maxDuration = 300;

const body = z.object({ conversationId: z.uuid().optional(), message: z.string().trim().min(1).max(4000) });

/** D-062: one user message → Claude tool loop (reads run as the user; writes become proposals). */
export async function POST(request: NextRequest) {
  return handle(request, "dashboard.access", async ({ actor }) => {
    const parsed = await parseJson(request, body);
    if ("response" in parsed) return parsed.response;
    if (!(await checkRateLimit("ai", actor.userId))) {
      return problem({ status: 429, code: "RATE_LIMITED", title: "Too many messages. Wait a minute.", requestId: actor.requestId });
    }
    try {
      return NextResponse.json(await chat(actor, parsed.data), { headers: { "cache-control": "no-store" } });
    } catch (e) {
      if (e instanceof AiNotConfiguredError) return problem({ status: 503, code: "AI_NOT_CONFIGURED", title: "Al Wasl Intelligence is not connected.", requestId: actor.requestId });
      if (e instanceof ConversationTooLongError) return problem({ status: 409, code: "CONVERSATION_TOO_LONG", title: "This conversation is full. Start a new one.", requestId: actor.requestId });
      if (e instanceof ToolInputError) return problem({ status: 404, code: "NOT_FOUND", title: e.message, requestId: actor.requestId });
      if (e instanceof Anthropic.RateLimitError) return problem({ status: 429, code: "AI_BUSY", title: "The AI service is busy. Try again shortly.", requestId: actor.requestId });
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
        console.error("[ai] provider rejected the API key", actor.requestId);
        return problem({ status: 503, code: "AI_NOT_CONFIGURED", title: "Al Wasl Intelligence is not connected.", requestId: actor.requestId });
      }
      if (e instanceof Anthropic.APIError) {
        console.error("[ai] provider error", actor.requestId, e.status);
        return problem({ status: 502, code: "AI_UNAVAILABLE", title: "The AI service is unavailable. Try again.", requestId: actor.requestId });
      }
      throw e;
    }
  });
}
