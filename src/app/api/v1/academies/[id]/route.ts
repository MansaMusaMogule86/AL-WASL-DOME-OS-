import type { NextRequest } from "next/server";
import { z } from "zod";
import { handle } from "@/lib/api/handler";
import { json, problem } from "@/lib/api/problem";
import { issues } from "@/modules/bookings/schemas";
import { academyInput } from "@/modules/academies/schemas";
import { getAcademy } from "@/modules/academies/server/queries";
import { AcademyNotFound, saveAcademy } from "@/modules/academies/server/service";

type Params = { params: Promise<{ id: string }> };
const notFound = () => problem({ status: 404, code: "NOT_FOUND", title: "Academy not found." });

/** GET /api/v1/academies/:id — profile with contacts and verification sources (academies.read). */
export async function GET(request: NextRequest, { params }: Params) {
  return handle(request, "academies.read", async ({ actor }) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return notFound();
    const data = await getAcademy(actor, id.data);
    return data ? json({ data }) : notFound();
  });
}

/**
 * PATCH /api/v1/academies/:id — partial update (academies.manage). The body is merged over the current record
 * and the result is validated as a whole, so the same rules apply as on create.
 */
export async function PATCH(request: NextRequest, { params }: Params) {
  return handle(request, "academies.manage", async ({ actor }) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return notFound();
    let patch: unknown;
    try {
      patch = await request.json();
    } catch {
      return problem({ status: 400, code: "INVALID_JSON", title: "Request body must be JSON." });
    }
    if (typeof patch !== "object" || patch === null || Array.isArray(patch)) {
      return problem({ status: 422, code: "VALIDATION_FAILED", title: "The request is invalid." });
    }
    const current = await getAcademy(actor, id.data);
    if (!current) return notFound();
    const { academy: a } = current;
    const merged = academyInput.safeParse({
      nameEn: a.nameEn, nameAr: a.nameAr ?? undefined, legalName: a.legalName ?? undefined, category: a.category,
      relationshipStatus: a.relationshipStatus, verificationStatus: a.verificationStatus, pipelineStage: a.pipelineStage,
      website: a.website ?? undefined, email: a.email ?? undefined, phone: a.phone ?? undefined,
      locationNote: a.locationNote ?? undefined, programs: a.programs, advertisedAgeMin: a.advertisedAgeMin ?? undefined,
      advertisedAgeMax: a.advertisedAgeMax ?? undefined, advertisedWeekdays: a.advertisedWeekdays,
      advertisedHours: a.advertisedHours ?? undefined, color: a.color ?? undefined, notes: a.notes ?? undefined,
      ...patch,
    });
    if (!merged.success) {
      return problem({ status: 422, code: "VALIDATION_FAILED", title: "The request is invalid.", errors: issues(merged.error) });
    }
    try {
      await saveAcademy(actor, merged.data, id.data);
    } catch (e) {
      if (e instanceof AcademyNotFound) return notFound();
      throw e;
    }
    return json({ data: (await getAcademy(actor, id.data))!.academy });
  });
}
