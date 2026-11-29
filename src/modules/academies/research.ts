/**
 * Operator import of PRELIMINARY academy research (D-045). Idempotent: academies match on the
 * normalized name (unique index), sources on (academy, type, url, checked_on). Existing academies are
 * never overwritten — staff edits win. Rows inherit the organization's is_demo flag.
 * Creates directory records only: never contracts, reservations or invoices.
 */
import type postgres from "postgres";
import type { ResearchFile } from "./schemas";

export interface ResearchImportResult {
  organizationId: string;
  isDemo: boolean;
  created: string[];
  existing: string[];
  sourcesAdded: number;
}

export async function applyAcademyResearch(
  sql: postgres.Sql,
  organizationSlug: string,
  file: ResearchFile,
): Promise<ResearchImportResult> {
  return sql.begin(async (tx) => {
    await tx`select set_config('app.audit_reason', 'academy research import (preliminary, D-045)', true)`;
    const [org] = await tx<{ id: string; is_demo: boolean }[]>`
      select id, is_demo from app.organizations where slug = ${organizationSlug}`;
    if (!org) throw new Error(`organization "${organizationSlug}" not found`);

    const result: ResearchImportResult = { organizationId: org.id, isDemo: org.is_demo, created: [], existing: [], sourcesAdded: 0 };
    for (const a of file.academies) {
      const inserted = await tx<{ id: string }[]>`
        insert into app.academies (organization_id, name_en, name_ar, legal_name, category, relationship_status,
                                   verification_status, pipeline_stage, website, email, phone, location_note, programs,
                                   advertised_age_min, advertised_age_max, advertised_weekdays, advertised_hours,
                                   color, notes, is_demo)
        values (${org.id}, ${a.nameEn}, ${a.nameAr ?? null}, ${a.legalName ?? null}, ${a.category}, ${a.relationshipStatus},
                ${a.verificationStatus}, ${a.pipelineStage}, ${a.website ?? null}, ${a.email ?? null}, ${a.phone ?? null},
                ${a.locationNote ?? null}, ${a.programs}::text[], ${a.advertisedAgeMin ?? null}, ${a.advertisedAgeMax ?? null},
                ${a.advertisedWeekdays}::smallint[], ${a.advertisedHours ?? null}, ${a.color ?? null}, ${a.notes ?? null},
                ${org.is_demo})
        on conflict (organization_id, lower(btrim(name_en))) do nothing
        returning id`;
      let academyId = inserted[0]?.id;
      if (academyId) result.created.push(a.nameEn);
      else {
        const [row] = await tx<{ id: string }[]>`
          select id from app.academies where organization_id = ${org.id} and lower(btrim(name_en)) = lower(btrim(${a.nameEn}))`;
        academyId = row!.id;
        result.existing.push(a.nameEn);
      }
      for (const s of a.sources) {
        const added = await tx`
          insert into app.academy_verification_sources (organization_id, academy_id, source_type, url, checked_on, outcome,
                                                        summary, is_demo)
          values (${org.id}, ${academyId}, ${s.sourceType}, ${s.url ?? null}, ${s.checkedOn ?? null}, ${s.outcome},
                  ${s.summary}, ${org.is_demo})
          on conflict (academy_id, source_type, coalesce(url, ''), coalesce(checked_on, '0001-01-01'::date)) do nothing
          returning id`;
        result.sourcesAdded += added.length;
      }
    }
    return result;
  });
}
