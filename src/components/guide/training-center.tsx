"use client";

import {
  CheckCircle2Icon,
  Clock3Icon,
  LockIcon,
  PlayIcon,
  PresentationIcon,
  RotateCcwIcon,
  UsersIcon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useTour } from "@/components/guide/tour-provider";
import { Button } from "@/components/ui/button";
import { Badge, PageHeader, Panel, Select } from "@/components/ui/primitives";
import { getAvailableVoices, isNarrationSupported } from "@/modules/guide/narration";
import { canStartTutorial, filterAuthorizedSteps, TUTORIAL_REGISTRY } from "@/modules/guide/registry";
import type { TeamTrainingAnalytics, TutorialDefinition } from "@/modules/guide/types";

export interface TrainingCenterProps {
  locale: "en" | "ar";
  teamAnalytics: TeamTrainingAnalytics | null;
}

export function TrainingCenter({ locale, teamAnalytics }: TrainingCenterProps) {
  const t = useTranslations("guide");
  const { permissions, preferences, startTour, updatePreferences, getProgressFor } = useTour();
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const speechSupported = isNarrationSupported();

  useEffect(() => {
    if (!speechSupported) return;
    const load = () => setVoices(getAvailableVoices(locale));
    load();
    window.speechSynthesis.addEventListener?.("voiceschanged", load);
    return () => window.speechSynthesis.removeEventListener?.("voiceschanged", load);
  }, [locale, speechSupported]);

  const liveModules = TUTORIAL_REGISTRY.filter((m) => canStartTutorial(m, permissions));
  const pendingModules = TUTORIAL_REGISTRY.filter((m) => m.availability === "pending");

  const completedModules = liveModules.filter((m) => getProgressFor(m.id)?.status === "completed");
  const availableModules = liveModules.filter((m) => getProgressFor(m.id)?.status !== "completed");

  const renderModuleCard = (mod: TutorialDefinition) => {
    const rec = getProgressFor(mod.id);
    const steps = filterAuthorizedSteps(mod, permissions);
    const totalSteps = steps.length;
    const completedSteps = rec ? Math.min(totalSteps, rec.completedStepIds.length) : 0;
    const pct =
      rec?.status === "completed"
        ? 100
        : totalSteps > 0
          ? Math.round((completedSteps / totalSteps) * 100)
          : 0;
    const status = rec?.status ?? "not_started";
    const isResumable = status === "in_progress";
    const isDone = status === "completed";
    const supportsPresent = mod.modes.includes("presentation");

    return (
      <Panel key={mod.id} className="flex flex-col justify-between gap-3 p-4">
        <div className="grid gap-2">
          <div className="flex items-start justify-between gap-2">
            <Badge tone="neutral">{t(`categories.${mod.category}`)}</Badge>
            <Badge tone={isDone ? "success" : isResumable ? "warning" : "neutral"}>
              {t(`statuses.${status}`)}
            </Badge>
          </div>
          <h3 className="text-[15px] font-semibold leading-snug">{t(mod.titleKey)}</h3>
          <p className="text-xs leading-relaxed text-muted-foreground">{t(mod.descriptionKey)}</p>
        </div>

        <div className="grid gap-2.5 border-t pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>
              {t("center.stepsCount", { count: totalSteps })} · {t("center.minutes", { minutes: mod.estimatedMinutes })}
            </span>
            <span className="font-mono tabular-nums">{pct}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${pct}%` }} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant={isDone ? "outline" : "brand"}
              size="sm"
              data-testid={`training-start-${mod.id}`}
              onClick={() => startTour(mod.id, { mode: mod.modes[0] ?? "interactive", resume: isResumable })}
              className="h-8 gap-1.5 text-xs font-semibold"
            >
              {isDone ? (
                <>
                  <RotateCcwIcon className="size-3.5" aria-hidden />
                  <span>{t("center.replay")}</span>
                </>
              ) : isResumable ? (
                <>
                  <PlayIcon className="size-3.5" aria-hidden />
                  <span>{t("center.resume")}</span>
                </>
              ) : (
                <>
                  <PlayIcon className="size-3.5" aria-hidden />
                  <span>{t("center.start")}</span>
                </>
              )}
            </Button>

            {supportsPresent ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => startTour(mod.id, { mode: "presentation", resume: false })}
                className="h-8 gap-1.5 text-xs"
              >
                <PresentationIcon className="size-3.5" aria-hidden />
                <span>{t("center.present")}</span>
              </Button>
            ) : null}
          </div>
        </div>
      </Panel>
    );
  };

  return (
    <div className="grid w-full gap-6">
      <PageHeader title={t("center.title")} subtitle={t("center.subtitle")} />

      {/* Voice Narration & Auto-Advance Settings */}
      <Panel className="grid gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-1">
            <h2 className="text-[15px] font-semibold">{t("center.narrationCardTitle")}</h2>
            <p className="text-xs text-muted-foreground">{t("center.narrationCardDesc")}</p>
          </div>
          {speechSupported ? (
            <Button
              type="button"
              variant={preferences.narrationEnabled ? "brand" : "outline"}
              size="sm"
              onClick={() => void updatePreferences({ narrationEnabled: !preferences.narrationEnabled })}
              className="h-8 gap-1.5 text-xs font-semibold"
            >
              {preferences.narrationEnabled ? (
                <Volume2Icon className="size-3.5" aria-hidden />
              ) : (
                <VolumeXIcon className="size-3.5" aria-hidden />
              )}
              <span>
                {t("menu.voiceNarration")}:{" "}
                {preferences.narrationEnabled ? t("menu.narrationOn") : t("menu.narrationOff")}
              </span>
            </Button>
          ) : (
            <Badge tone="neutral">{t("center.narrationUnsupported")}</Badge>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-xs font-medium">
            <span>{t("center.narrationRate")}</span>
            <Select
              value={String(preferences.narrationRate)}
              onChange={(e) => void updatePreferences({ narrationRate: Number(e.target.value) })}
              disabled={!speechSupported}
            >
              <option value="0.85">0.85×</option>
              <option value="1">1.0×</option>
              <option value="1.15">1.15×</option>
              <option value="1.35">1.35×</option>
            </Select>
          </label>

          <label className="grid gap-1 text-xs font-medium">
            <span>{t("center.narrationVoice")}</span>
            <Select
              value={preferences.narrationVoice ?? ""}
              onChange={(e) => void updatePreferences({ narrationVoice: e.target.value || null })}
              disabled={!speechSupported || voices.length === 0}
            >
              <option value="">{t("center.narrationDefaultVoice")}</option>
              {voices.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </Select>
          </label>

          <label className="grid gap-1 text-xs font-medium">
            <span>{t("center.autoAdvance")}</span>
            <Select
              value={String(preferences.autoAdvanceSeconds)}
              onChange={(e) => void updatePreferences({ autoAdvanceSeconds: Number(e.target.value) })}
            >
              {[4, 6, 8, 10, 15].map((sec) => (
                <option key={sec} value={String(sec)}>
                  {t("center.seconds", { count: sec })}
                </option>
              ))}
            </Select>
          </label>
        </div>
      </Panel>

      {/* Owner / Manager Team Training Analytics (staff.read) */}
      {teamAnalytics ? (
        <Panel className="grid gap-4 p-4 sm:p-5" data-testid="training-team-analytics">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UsersIcon className="size-4 text-brand" aria-hidden />
              <h2 className="text-[15px] font-semibold">{t("center.analyticsTitle")}</h2>
            </div>
            <span className="text-[11px] text-muted-foreground">{t("center.analyticsDisclaimer")}</span>
          </div>

          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-control border bg-surface p-3">
              <dt className="text-xs text-muted-foreground">{t("center.startedStaff")}</dt>
              <dd className="mt-1 text-xl font-bold tabular-nums">
                {teamAnalytics.startedOnboarding} / {teamAnalytics.totalStaff}
              </dd>
            </div>
            <div className="rounded-control border bg-surface p-3">
              <dt className="text-xs text-muted-foreground">{t("center.completedStaff")}</dt>
              <dd className="mt-1 text-xl font-bold tabular-nums">
                {teamAnalytics.completedOnboarding} / {teamAnalytics.totalStaff}
              </dd>
            </div>
            <div className="rounded-control border bg-surface p-3">
              <dt className="text-xs text-muted-foreground">{t("center.completionRate")}</dt>
              <dd className="mt-1 text-xl font-bold tabular-nums">{teamAnalytics.completionRatePct}%</dd>
            </div>
            <div className="rounded-control border bg-surface p-3">
              <dt className="text-xs text-muted-foreground">{t("center.avgDuration")}</dt>
              <dd className="mt-1 text-xl font-bold tabular-nums">
                {teamAnalytics.averageDurationSeconds != null
                  ? t("center.seconds", { count: teamAnalytics.averageDurationSeconds })
                  : "—"}
              </dd>
            </div>
          </dl>
        </Panel>
      ) : null}

      {/* Available Modules */}
      {availableModules.length > 0 ? (
        <section className="grid gap-3">
          <h2 className="text-[16px] font-semibold">{t("center.availableHeading")}</h2>
          <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {availableModules.map(renderModuleCard)}
          </div>
        </section>
      ) : null}

      {/* Completed Modules */}
      {completedModules.length > 0 ? (
        <section className="grid gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2Icon className="size-4 text-success" aria-hidden />
            <h2 className="text-[16px] font-semibold">{t("center.completedHeading")}</h2>
          </div>
          <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
            {completedModules.map(renderModuleCard)}
          </div>
        </section>
      ) : null}

      {/* Upcoming Modules (Pending Phase Gate) */}
      <section className="grid gap-3">
        <div className="grid gap-1">
          <div className="flex items-center gap-2">
            <Clock3Icon className="size-4 text-muted-foreground" aria-hidden />
            <h2 className="text-[16px] font-semibold">{t("center.upcomingHeading")}</h2>
          </div>
          <p className="text-xs text-muted-foreground">{t("center.upcomingNotice")}</p>
        </div>
        <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {pendingModules.map((mod) => (
            <Panel key={mod.id} className="flex flex-col justify-between gap-3 border-dashed p-4 opacity-80">
              <div className="grid gap-2">
                <div className="flex items-start justify-between gap-2">
                  <Badge tone="neutral">{t(`categories.${mod.category}`)}</Badge>
                  <Badge tone="neutral">{mod.pendingPhase ?? "Pending"}</Badge>
                </div>
                <h3 className="text-[15px] font-semibold leading-snug">{t(mod.titleKey)}</h3>
                <p className="text-xs leading-relaxed text-muted-foreground">{t(mod.descriptionKey)}</p>
              </div>
              <div className="flex items-center gap-1.5 border-t pt-2.5 text-[11px] text-muted-foreground">
                <LockIcon className="size-3.5" aria-hidden />
                <span>{mod.pendingPhase ?? "Pending"}</span>
              </div>
            </Panel>
          ))}
        </div>
      </section>
    </div>
  );
}
