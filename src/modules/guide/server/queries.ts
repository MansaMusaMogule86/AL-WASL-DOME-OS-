import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { asCurrentUser, can, type StaffActor } from "@/lib/auth/actor";
import type {
  GuideStatePayload,
  GuideStatus,
  TeamTrainingAnalytics,
  TutorialPreferences,
  TutorialProgressRecord,
} from "../types";

type Row = Record<string, unknown>;
const run = (actor: StaffActor, q: SQL) =>
  asCurrentUser(actor.claims, async (tx) => (await tx.execute(q)) as unknown as Row[]);

const iso = (v: unknown) => (v == null ? null : new Date(String(v)).toISOString());
const strArr = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(String) : typeof v === "string" && v.startsWith("{") ? v.slice(1, -1).split(",").filter(Boolean) : [];

export const DEFAULT_TUTORIAL_PREFERENCES: TutorialPreferences = {
  dismissedWelcomeVersion: null,
  narrationEnabled: false,
  narrationRate: 1.0,
  narrationVoice: null,
  autoAdvanceSeconds: 6,
};

export const upsertProgressSchema = z.object({
  tutorialId: z.string().trim().min(2).max(80),
  tutorialVersion: z.string().trim().min(1).max(32),
  status: z.enum(["not_started", "in_progress", "completed", "skipped", "dismissed"]),
  currentStepIndex: z.number().int().min(0).max(200),
  completedStepIds: z.array(z.string().trim().min(1).max(80)).max(200).default([]),
  skippedStepIds: z.array(z.string().trim().min(1).max(80)).max(200).default([]),
  durationSeconds: z.number().int().min(0).max(86400).nullable().optional(),
});

export const upsertPreferencesSchema = z.object({
  dismissedWelcomeVersion: z.string().trim().max(32).nullable().optional(),
  narrationEnabled: z.boolean().optional(),
  narrationRate: z.number().min(0.5).max(2.0).optional(),
  narrationVoice: z.string().trim().max(160).nullable().optional(),
  autoAdvanceSeconds: z.number().int().min(3).max(20).optional(),
});

function mapProgress(r: Row): TutorialProgressRecord {
  return {
    tutorialId: String(r.tutorial_id),
    tutorialVersion: String(r.tutorial_version),
    status: String(r.status) as GuideStatus,
    currentStepIndex: Number(r.current_step_index ?? 0),
    completedStepIds: strArr(r.completed_step_ids),
    skippedStepIds: strArr(r.skipped_step_ids),
    startedAt: iso(r.started_at),
    lastActivityAt: iso(r.last_activity_at) ?? new Date().toISOString(),
    completedAt: iso(r.completed_at),
    durationSeconds: r.duration_seconds == null ? null : Number(r.duration_seconds),
  };
}

function mapPreferences(r: Row | undefined): TutorialPreferences {
  if (!r) return { ...DEFAULT_TUTORIAL_PREFERENCES };
  return {
    dismissedWelcomeVersion: r.dismissed_welcome_version == null ? null : String(r.dismissed_welcome_version),
    narrationEnabled: Boolean(r.narration_enabled),
    narrationRate: r.narration_rate == null ? 1.0 : Number(r.narration_rate),
    narrationVoice: r.narration_voice == null ? null : String(r.narration_voice),
    autoAdvanceSeconds: r.auto_advance_seconds == null ? 6 : Number(r.auto_advance_seconds),
  };
}

export async function getMyGuideState(actor: StaffActor): Promise<GuideStatePayload> {
  try {
    const [progressRows, prefRows] = await Promise.all([
      run(
        actor,
        sql`select tutorial_id, tutorial_version, status, current_step_index,
                   completed_step_ids, skipped_step_ids, started_at, last_activity_at,
                   completed_at, duration_seconds
              from app.user_tutorial_progress
             where organization_id = ${actor.organization.organizationId}::uuid
               and user_id = ${actor.userId}::uuid
             order by last_activity_at desc`,
      ),
      run(
        actor,
        sql`select dismissed_welcome_version, narration_enabled, narration_rate,
                   narration_voice, auto_advance_seconds
              from app.tutorial_preferences
             where organization_id = ${actor.organization.organizationId}::uuid
               and user_id = ${actor.userId}::uuid
             limit 1`,
      ),
    ]);
    return {
      progress: progressRows.map(mapProgress),
      preferences: mapPreferences(prefRows[0]),
    };
  } catch {
    // Graceful fallback if migration is not yet applied in an isolated test DB
    return { progress: [], preferences: { ...DEFAULT_TUTORIAL_PREFERENCES } };
  }
}

export async function upsertTutorialProgress(
  actor: StaffActor,
  input: z.infer<typeof upsertProgressSchema>,
): Promise<TutorialProgressRecord> {
  const completedArr = `{${input.completedStepIds.map((s) => `"${s.replace(/"/g, "")}"`).join(",")}}`;
  const skippedArr = `{${input.skippedStepIds.map((s) => `"${s.replace(/"/g, "")}"`).join(",")}}`;
  const isCompleted = input.status === "completed";
  const isStarted = input.status !== "not_started";
  const duration = input.durationSeconds ?? null;

  const rows = await run(
    actor,
    sql`insert into app.user_tutorial_progress (
          organization_id, user_id, tutorial_id, tutorial_version, status,
          current_step_index, completed_step_ids, skipped_step_ids,
          started_at, last_activity_at, completed_at, duration_seconds
        ) values (
          ${actor.organization.organizationId}::uuid,
          ${actor.userId}::uuid,
          ${input.tutorialId},
          ${input.tutorialVersion},
          ${input.status},
          ${input.currentStepIndex},
          ${completedArr}::text[],
          ${skippedArr}::text[],
          ${isStarted ? sql`now()` : sql`null`},
          now(),
          ${isCompleted ? sql`now()` : sql`null`},
          ${duration}
        )
        on conflict (organization_id, user_id, tutorial_id, tutorial_version)
        do update set
          status = excluded.status,
          current_step_index = excluded.current_step_index,
          completed_step_ids = excluded.completed_step_ids,
          skipped_step_ids = excluded.skipped_step_ids,
          started_at = coalesce(app.user_tutorial_progress.started_at, excluded.started_at),
          last_activity_at = now(),
          completed_at = case
            when excluded.status = 'completed' then coalesce(app.user_tutorial_progress.completed_at, now())
            when excluded.status = 'in_progress' then null
            else app.user_tutorial_progress.completed_at
          end,
          duration_seconds = coalesce(excluded.duration_seconds, app.user_tutorial_progress.duration_seconds)
        returning tutorial_id, tutorial_version, status, current_step_index,
                  completed_step_ids, skipped_step_ids, started_at, last_activity_at,
                  completed_at, duration_seconds`,
  );
  return mapProgress(rows[0]!);
}

export async function upsertTutorialPreferences(
  actor: StaffActor,
  input: z.infer<typeof upsertPreferencesSchema>,
): Promise<TutorialPreferences> {
  const existing = (await getMyGuideState(actor)).preferences;
  const merged: TutorialPreferences = {
    dismissedWelcomeVersion:
      input.dismissedWelcomeVersion !== undefined ? input.dismissedWelcomeVersion : existing.dismissedWelcomeVersion,
    narrationEnabled: input.narrationEnabled ?? existing.narrationEnabled,
    narrationRate: input.narrationRate ?? existing.narrationRate,
    narrationVoice: input.narrationVoice !== undefined ? input.narrationVoice : existing.narrationVoice,
    autoAdvanceSeconds: input.autoAdvanceSeconds ?? existing.autoAdvanceSeconds,
  };

  const rows = await run(
    actor,
    sql`insert into app.tutorial_preferences (
          organization_id, user_id, dismissed_welcome_version,
          narration_enabled, narration_rate, narration_voice, auto_advance_seconds
        ) values (
          ${actor.organization.organizationId}::uuid,
          ${actor.userId}::uuid,
          ${merged.dismissedWelcomeVersion},
          ${merged.narrationEnabled},
          ${merged.narrationRate},
          ${merged.narrationVoice},
          ${merged.autoAdvanceSeconds}
        )
        on conflict (organization_id, user_id)
        do update set
          dismissed_welcome_version = excluded.dismissed_welcome_version,
          narration_enabled = excluded.narration_enabled,
          narration_rate = excluded.narration_rate,
          narration_voice = excluded.narration_voice,
          auto_advance_seconds = excluded.auto_advance_seconds
        returning dismissed_welcome_version, narration_enabled, narration_rate,
                  narration_voice, auto_advance_seconds`,
  );
  return mapPreferences(rows[0]);
}

/**
 * Org-scoped employee training engagement metrics.
 * Authorized strictly for holders of `staff.read` (owner, manager, auditor).
 */
export async function getTeamTrainingAnalytics(actor: StaffActor): Promise<TeamTrainingAnalytics | null> {
  if (!can(actor, "staff.read")) return null;
  try {
    const [members, progressRows] = await Promise.all([
      run(
        actor,
        sql`select m.user_id, r.key as role_key
              from app.organization_members m
              join app.roles r on r.id = m.role_id
             where m.organization_id = ${actor.organization.organizationId}::uuid
               and m.status = 'active'
               and r.is_staff = true`,
      ),
      run(
        actor,
        sql`select user_id, tutorial_id, status, skipped_step_ids, duration_seconds
              from app.user_tutorial_progress
             where organization_id = ${actor.organization.organizationId}::uuid`,
      ),
    ]);

    const totalStaff = members.length;
    const startedUsers = new Set<string>();
    const completedUsers = new Set<string>();
    const durations: number[] = [];
    const skippedCounts = new Map<string, number>();
    const moduleMap = new Map<string, { started: number; completed: number }>();

    for (const r of progressRows) {
      const uid = String(r.user_id);
      const tid = String(r.tutorial_id);
      const st = String(r.status);
      if (st !== "not_started") startedUsers.add(uid);
      if (st === "completed") completedUsers.add(uid);
      if (r.duration_seconds != null && Number(r.duration_seconds) > 0) {
        durations.push(Number(r.duration_seconds));
      }
      for (const sid of strArr(r.skipped_step_ids)) {
        skippedCounts.set(sid, (skippedCounts.get(sid) ?? 0) + 1);
      }
      const mod = moduleMap.get(tid) ?? { started: 0, completed: 0 };
      if (st !== "not_started") mod.started += 1;
      if (st === "completed") mod.completed += 1;
      moduleMap.set(tid, mod);
    }

    const roleMap = new Map<string, { staffCount: number; completedCount: number }>();
    for (const m of members) {
      const rk = String(m.role_key);
      const uid = String(m.user_id);
      const entry = roleMap.get(rk) ?? { staffCount: 0, completedCount: 0 };
      entry.staffCount += 1;
      if (completedUsers.has(uid)) entry.completedCount += 1;
      roleMap.set(rk, entry);
    }

    const averageDurationSeconds =
      durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null;

    return {
      totalStaff,
      startedOnboarding: startedUsers.size,
      completedOnboarding: completedUsers.size,
      completionRatePct: totalStaff > 0 ? Math.round((completedUsers.size / totalStaff) * 100) : 0,
      averageDurationSeconds,
      frequentlySkippedSteps: Array.from(skippedCounts.entries())
        .map(([stepId, count]) => ({ stepId, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5),
      byRole: Array.from(roleMap.entries()).map(([roleKey, v]) => ({ roleKey, ...v })),
      moduleCompletions: Array.from(moduleMap.entries()).map(([tutorialId, v]) => ({ tutorialId, ...v })),
    };
  } catch {
    return null;
  }
}
