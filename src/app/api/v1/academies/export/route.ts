import { sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { handle, parseQuery } from "@/lib/api/handler";
import { asCurrentUser } from "@/lib/auth/actor";
import { csvCell } from "@/lib/csv";
import { businessDateOf } from "@/lib/dates";
import { listQuery } from "@/modules/academies/schemas";
import { listAcademies, type AcademyRow } from "@/modules/academies/server/queries";

const COLUMNS: [string, (a: AcademyRow) => unknown][] = [
  ["name_en", (a) => a.nameEn], ["name_ar", (a) => a.nameAr], ["legal_name", (a) => a.legalName],
  ["category", (a) => a.category], ["relationship_status", (a) => a.relationshipStatus],
  ["verification_status", (a) => a.verificationStatus], ["pipeline_stage", (a) => a.pipelineStage],
  ["website", (a) => a.website], ["email", (a) => a.email], ["phone", (a) => a.phone],
  ["primary_contact", (a) => a.primaryContact?.name], ["primary_contact_phone", (a) => a.primaryContact?.phone],
  ["advertised_weekdays", (a) => a.advertisedWeekdays.join(" ")], ["advertised_hours", (a) => a.advertisedHours],
  ["programs", (a) => a.programs.join("; ")], ["sources", (a) => a.sourceCount], ["last_checked_on", (a) => a.lastCheckedOn],
  ["is_demo", (a) => a.isDemo], ["archived_at", (a) => a.archivedAt],
];

/** GET /api/v1/academies/export — CSV of the filtered directory (academies.export, audited). */
export async function GET(request: NextRequest) {
  return handle(request, "academies.export", async ({ actor }) => {
    const q = parseQuery(request, listQuery);
    if ("response" in q) return q.response;
    const rows: AcademyRow[] = [];
    for (let page = 1; page <= 100; page++) {
      const chunk = await listAcademies(actor, { ...q.data, page, pageSize: 100 });
      rows.push(...chunk.rows);
      if (rows.length >= chunk.total || chunk.rows.length === 0) break;
    }
    await asCurrentUser(actor.claims, (tx) =>
      tx.execute(sql`select app.log_event(${actor.organization.organizationId}::uuid, 'academies.exported', 'academies', null,
                                          ${JSON.stringify({ rows: rows.length, filters: q.data })}::jsonb)`),
    );
    const body = [COLUMNS.map(([h]) => h).join(","), ...rows.map((a) => COLUMNS.map(([, f]) => csvCell(f(a))).join(","))].join("\r\n");
    return new NextResponse(`﻿${body}\r\n`, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="academies-${businessDateOf(new Date())}.csv"`,
        "cache-control": "no-store",
      },
    });
  });
}
