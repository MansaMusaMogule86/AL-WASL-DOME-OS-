import type { NextRequest } from "next/server";
import { handle, parseJson, parseQuery } from "@/lib/api/handler";
import { json } from "@/lib/api/problem";
import { academyInput, listQuery } from "@/modules/academies/schemas";
import { getAcademy, listAcademies } from "@/modules/academies/server/queries";
import { saveAcademy } from "@/modules/academies/server/service";

/** GET /api/v1/academies — paginated directory (academies.read). No financial data exists in batch A. */
export async function GET(request: NextRequest) {
  return handle(request, "academies.read", async ({ actor }) => {
    const q = parseQuery(request, listQuery);
    if ("response" in q) return q.response;
    const { rows, total } = await listAcademies(actor, q.data);
    return json({ data: rows, meta: { total, page: q.data.page, pageSize: q.data.pageSize } });
  });
}

/** POST /api/v1/academies — create (academies.manage). Duplicate names → 409 DUPLICATE. */
export async function POST(request: NextRequest) {
  return handle(request, "academies.manage", async ({ actor }) => {
    const body = await parseJson(request, academyInput);
    if ("response" in body) return body.response;
    const id = await saveAcademy(actor, body.data);
    return json({ data: (await getAcademy(actor, id))!.academy }, 201, { location: `/api/v1/academies/${id}` });
  });
}
