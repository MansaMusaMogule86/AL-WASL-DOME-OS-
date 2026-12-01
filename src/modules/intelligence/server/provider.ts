/**
 * D-063: LLM provider for Al Wasl Intelligence — any OpenAI-compatible Chat Completions endpoint (OpenRouter today; a
 * self-hosted router later) selected by configuration only:
 *   AI_BASE_URL  default https://openrouter.ai/api/v1
 *   AI_API_KEY   server-only secret (never NEXT_PUBLIC_)
 *   AI_MODELS    ordered, comma-separated model ids: the first is primary, the rest are fallbacks
 * Fallback is client-side (works with any router): a model that times out, is rate-limited, is unavailable or returns an
 * error body is skipped and the next model is tried with the same request. A rejected key (401/403) stops immediately.
 * No project, user or organization identifiers are sent besides the conversation content itself.
 */

export interface ToolCall { id: string; type: "function"; function: { name: string; arguments: string } }
export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };
export interface ToolDef { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } }

export interface CompletionRequest { messages: ChatMessage[]; tools: ToolDef[]; maxTokens?: number }
export interface Completion {
  model: string;
  message: { content: string | null; tool_calls?: ToolCall[] };
  finishReason: string | null;
  usage: { input: number; output: number };
}
export type Complete = (req: CompletionRequest) => Promise<Completion>;

export const DEFAULT_BASE_URL = "https://openrouter.ai/api/v1";

export class AiNotConfiguredError extends Error {}
/** Every configured model failed; `status` is the last HTTP status (0 = network / timeout). */
export class AiUnavailableError extends Error {
  constructor(readonly status: number, readonly attempts: { model: string; status: number }[]) {
    super(`all models failed: ${attempts.map((a) => `${a.model}=${a.status}`).join(", ")}`);
  }
}

export interface ProviderConfig { baseUrl?: string; apiKey?: string; models?: string; timeoutMs?: number }

export function parseModels(list: string | undefined): string[] {
  return [...new Set((list ?? "").split(",").map((m) => m.trim()).filter((m) => /^[A-Za-z0-9._:/@-]{2,120}$/.test(m)))];
}

export function createProvider(cfg: ProviderConfig, fetchImpl: typeof fetch = fetch): Complete {
  const apiKey = cfg.apiKey?.trim();
  const models = parseModels(cfg.models);
  if (!apiKey) throw new AiNotConfiguredError("AI_API_KEY is not set");
  if (models.length === 0) throw new AiNotConfiguredError("AI_MODELS is not set");
  const url = `${(cfg.baseUrl?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, "")}/chat/completions`;
  const timeoutMs = cfg.timeoutMs ?? 90_000;

  return async (req) => {
    const attempts: { model: string; status: number }[] = [];
    for (const model of models) {
      let status = 0;
      try {
        const res = await fetchImpl(url, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model,
            messages: req.messages,
            tools: req.tools.length ? req.tools : undefined,
            tool_choice: req.tools.length ? "auto" : undefined,
            max_tokens: req.maxTokens ?? 4096,
            temperature: 0.2,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        status = res.status;
        if (status === 401 || status === 403) throw new AiNotConfiguredError(`the AI endpoint rejected the key (${status})`);
        const body = (await res.json().catch(() => null)) as {
          error?: unknown; model?: string;
          choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] }; finish_reason?: string | null }[];
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        } | null;
        const choice = body?.choices?.[0];
        if (res.ok && body && !body.error && choice?.message) {
          return {
            model: body.model ?? model,
            message: { content: choice.message.content ?? null, tool_calls: choice.message.tool_calls?.length ? choice.message.tool_calls : undefined },
            finishReason: choice.finish_reason ?? null,
            usage: { input: body.usage?.prompt_tokens ?? 0, output: body.usage?.completion_tokens ?? 0 },
          };
        }
        if (res.ok) status = 502;   // 200 with an error body or no choice: treat as a failed model
      } catch (e) {
        if (e instanceof AiNotConfiguredError) throw e;
        // network error or timeout → status 0, try the next model
      }
      attempts.push({ model, status });
    }
    throw new AiUnavailableError(attempts[attempts.length - 1]?.status ?? 0, attempts);
  };
}
