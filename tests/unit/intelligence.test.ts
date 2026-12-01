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
