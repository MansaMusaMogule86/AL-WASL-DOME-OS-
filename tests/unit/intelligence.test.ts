/** D-062: the assistant's tool registry is typed, permission-gated and exportable as JSON Schema. */
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("server-only", () => ({}));

describe("intelligence tools", async () => {
  const { TOOLS } = await import("@/modules/intelligence/server/tools");
  const { minorToMajor, ENTITIES } = await import("@/modules/intelligence/server/records");
  const { PERMISSIONS } = await import("@/modules/permissions/catalogue");

  it("every tool has a unique API-safe name and a JSON Schema object input", () => {
    const names = TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const t of TOOLS) {
      expect(t.name).toMatch(/^[a-z_]{2,60}$/);
      const schema = z.toJSONSchema(t.schema, { io: "input", unrepresentable: "any" }) as { type?: string };
      expect(schema.type, t.name).toBe("object");
    }
  });

  it("write tools are proposals with a real permission and say so", () => {
    const writes = TOOLS.filter((t) => t.kind === "write");
    expect(writes.length).toBeGreaterThanOrEqual(10);
    for (const t of writes) {
      expect((PERMISSIONS as readonly string[]).includes(t.permission!), t.name).toBe(true);
      expect(t.description.startsWith("PROPOSE"), t.name).toBe(true);
    }
  });

  it("entities map to plain table names", () => {
    for (const e of Object.values(ENTITIES)) expect(e.table).toMatch(/^[a-z_]+$/);
  });

  it("minor units format without floats", () => {
    expect(minorToMajor("12345")).toBe("123.45");
    expect(minorToMajor(5n)).toBe("0.05");
    expect(minorToMajor("-250")).toBe("-2.50");
    expect(minorToMajor("90071992547409930")).toBe("900719925474099.30");
    expect(minorToMajor(null)).toBeNull();
  });
});

describe("intelligence provider (OpenAI-compatible, client-side fallback)", async () => {
  const { createProvider, parseModels, AiNotConfiguredError, AiUnavailableError } = await import("@/modules/intelligence/server/provider");
  const ok = (model: string, content = "hi") => new Response(JSON.stringify({ model, choices: [{ message: { content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 3, completion_tokens: 2 } }), { status: 200 });
  const req = { messages: [{ role: "user" as const, content: "x" }], tools: [] };

  it("needs a key and at least one valid model id", () => {
    expect(() => createProvider({ models: "a/b" })).toThrow(AiNotConfiguredError);
    expect(() => createProvider({ apiKey: "k", models: " , " })).toThrow(AiNotConfiguredError);
    expect(parseModels("a/b, c/d:free ,a/b,bad id")).toEqual(["a/b", "c/d:free"]);
  });

  it("uses the primary model and the configured endpoint with a bearer key", async () => {
    const f = vi.fn(async (...args: [string | URL | Request, RequestInit?]) => (void args, ok("a/b")));
    const r = await createProvider({ apiKey: "k1", models: "a/b,c/d", baseUrl: "https://router.example/v1/" }, f as unknown as typeof fetch)(req);
    expect(r).toMatchObject({ model: "a/b", message: { content: "hi" }, usage: { input: 3, output: 2 } });
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(f.mock.calls[0]![0])).toBe("https://router.example/v1/chat/completions");
    expect((f.mock.calls[0]![1]!.headers as Record<string, string>).authorization).toBe("Bearer k1");
    expect(JSON.parse(String(f.mock.calls[0]![1]!.body)).model).toBe("a/b");
  });

  it("falls back on 429 / 5xx / network errors / error bodies, in order", async () => {
    const seq = [new Response("busy", { status: 429 }), new Response("{}", { status: 503 }), "throw",
      new Response(JSON.stringify({ error: { message: "x" } }), { status: 200 }), ok("e/f", "answer")];
    const models: string[] = [];
    const f = vi.fn(async (_u: unknown, init?: RequestInit) => {
      models.push(JSON.parse(String(init!.body)).model);
      const next = seq.shift();
      if (next === "throw") throw new TypeError("fetch failed");
      return next as Response;
    });
    const r = await createProvider({ apiKey: "k", models: "m1,m2,m3,m4,e/f" }, f as unknown as typeof fetch)(req);
    expect(models).toEqual(["m1", "m2", "m3", "m4", "e/f"]);
    expect(r.message.content).toBe("answer");
  });

  it("stops on a rejected key and reports when every model failed", async () => {
    const f401 = vi.fn(async () => new Response("no", { status: 401 }));
    await expect(createProvider({ apiKey: "k", models: "m1,m2" }, f401 as unknown as typeof fetch)(req)).rejects.toThrow(AiNotConfiguredError);
    expect(f401).toHaveBeenCalledTimes(1);
    const f500 = vi.fn(async () => new Response("x", { status: 500 }));
    await expect(createProvider({ apiKey: "k", models: "m1,m2" }, f500 as unknown as typeof fetch)(req)).rejects.toBeInstanceOf(AiUnavailableError);
    expect(f500).toHaveBeenCalledTimes(2);
  });
});
