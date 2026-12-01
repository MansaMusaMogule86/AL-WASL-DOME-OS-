import { sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { asCurrentUser } from "@/lib/auth/actor";
import { handle } from "@/lib/api/handler";
import { problem } from "@/lib/api/problem";
import { exportRows } from "@/modules/finance/server/reports";

const REPORTS = ["payments", "expenses", "invoices", "refunds"] as const;

/** CSV export of one month's financial documents (finance.export; every export is written to the audit log). Amounts in fils. */
export async function GET(request: NextRequest) {
  return handle(request, "finance.export", async ({ actor }) => {
    const report = request.nextUrl.searchParams.get("report") ?? "";
    const month = request.nextUrl.searchParams.get("month") ?? "";
    if (!(REPORTS as readonly string[]).includes(report) || !/^\d{4}-\d{2}$/.test(month)) {
      return problem({ status: 422, code: "VALIDATION_FAILED", title: "Unknown report or month." });
    }
    await asCurrentUser(actor.claims, (tx) => tx.execute(sql`select app.record_export(${actor.organization.organizationId}::uuid, ${report}, ${month})`));
    const rows = await exportRows(actor, report as (typeof REPORTS)[number], month);
    const cols = rows[0] ? Object.keys(rows[0]) : ["no_rows"];
    const cell = (v: unknown) => {
      const s = v == null ? "" : v instanceof Date ? v.toISOString() : String(v);
      const safe = /^[=+\-@]/.test(s) && !/^-?\d+$/.test(s) ? `'${s}` : s;       // no spreadsheet formulas
      return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const csv = "﻿" + [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n";
    return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${report}-${month}.csv"`, "cache-control": "no-store" } });
  });
}
