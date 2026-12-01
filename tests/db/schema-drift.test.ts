/**
 * Guards against drift between SQL migrations (source of truth) and the
 * Drizzle mirror in src/db/schema.
 */
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { admin } from "./helpers";

const tables = (Object.values(schema) as unknown[]).filter((v): v is PgTable => is(v, PgTable));

describe("Drizzle schema matches the database", () => {
  it("covers every table in the app schema", async () => {
    const rows = await admin`select table_name from information_schema.tables
                              where table_schema = 'app' and table_type = 'BASE TABLE' order by 1`;
    const drizzleNames = tables.map((t) => getTableConfig(t).name).sort();
    expect(drizzleNames).toEqual(rows.map((r) => r.table_name));
  });

  for (const table of tables) {
    const cfg = getTableConfig(table);
    it(`${cfg.name}: columns, nullability and types`, async () => {
      const rows = await admin`
        select column_name, is_nullable = 'YES' as nullable, udt_name
          from information_schema.columns
         where table_schema = 'app' and table_name = ${cfg.name} order by column_name`;
      const db = rows.map((r) => ({ name: r.column_name, nullable: r.nullable, type: r.udt_name }));
      const aliases: Record<string, string> = {
        "timestamp with time zone": "timestamptz",
        bigint: "int8",
        integer: "int4",
        smallint: "int2",
        "smallint[]": "_int2",
        "text[]": "_text",
        "date[]": "_date",
        "uuid[]": "_uuid",
        boolean: "bool",
        char: "bpchar",
      };
      const normalize = (t: string) => {
        const base = t.replace(/\(\d+(,\s*\d+)?\)/, "").trim();
        return aliases[base] ?? base;
      };
      const drizzle = cfg.columns
        .map((c) => ({ name: c.name, nullable: !c.notNull, type: normalize(c.getSQLType()) }))
        .sort((a, b) => a.name.localeCompare(b.name));
      expect(drizzle).toEqual(db);
    });
  }
});
