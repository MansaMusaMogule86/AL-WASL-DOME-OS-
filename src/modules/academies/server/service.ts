import "server-only";
import { sql } from "drizzle-orm";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";
import { pgIntArray, pgTextArray } from "@/lib/pg-array";
import type { AcademyInput } from "../schemas";

/** Thrown when the target row does not exist in the actor's organization. */
export class AcademyNotFound extends Error {
  constructor() {
    super("academy not found");
  }
}

const values = (a: AcademyInput) => sql`${a.nameEn}, ${a.nameAr ?? null}, ${a.legalName ?? null}, ${a.category},
  ${a.relationshipStatus}, ${a.verificationStatus}, ${a.pipelineStage}, ${a.website ?? null}, ${a.email ?? null},
  ${a.phone ?? null}, ${a.locationNote ?? null}, ${pgTextArray(a.programs)}::text[], ${a.advertisedAgeMin ?? null}::smallint,
  ${a.advertisedAgeMax ?? null}::smallint, ${pgIntArray(a.advertisedWeekdays)}::smallint[], ${a.advertisedHours ?? null},
  ${a.color ?? null}, ${a.notes ?? null}`;

/** Create or update an academy as the current user (RLS: academies.manage). Returns the id. */
export async function saveAcademy(actor: StaffActor, a: AcademyInput, id?: string): Promise<string> {
  const org = actor.organization.organizationId;
  return asCurrentUser(actor.claims, async (tx) => {
    if (id) {
      const rows = (await tx.execute(sql`
        update app.academies set (name_en, name_ar, legal_name, category, relationship_status, verification_status,
               pipeline_stage, website, email, phone, location_note, programs, advertised_age_min, advertised_age_max,
               advertised_weekdays, advertised_hours, color, notes) = (${values(a)})
         where id = ${id}::uuid and organization_id = ${org}::uuid returning id`)) as unknown as { id: string }[];
      if (!rows[0]) throw new AcademyNotFound();
      return rows[0].id;
    }
    const rows = (await tx.execute(sql`
      insert into app.academies (organization_id, created_by, name_en, name_ar, legal_name, category, relationship_status,
             verification_status, pipeline_stage, website, email, phone, location_note, programs, advertised_age_min,
             advertised_age_max, advertised_weekdays, advertised_hours, color, notes)
      values (${org}::uuid, ${actor.userId}::uuid, ${values(a)}) returning id`)) as unknown as { id: string }[];
    return rows[0]!.id;
  });
}
