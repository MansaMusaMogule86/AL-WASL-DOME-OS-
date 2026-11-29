"use client";

import {
  BookOpenIcon,
  CompassIcon,
  GraduationCapIcon,
  PlayIcon,
  PresentationIcon,
  RotateCcwIcon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { DropdownMenu as DM } from "radix-ui";
import { useRef } from "react";
import { useTour } from "@/components/guide/tour-provider";
import { cn } from "@/lib/utils";
import { getPrimaryOnboardingTutorial } from "@/modules/guide/registry";

const itemCls =
  "flex h-9 cursor-default items-center gap-2.5 rounded-control px-2.5 text-xs font-medium outline-none data-[highlighted]:bg-muted";

/**
 * Compact Help & Training dropdown in the global application header.
 * Never renders a floating overlay button over charts or tables.
 */
export function GuideHeaderMenu() {
  const t = useTranslations("guide");
  const router = useRouter();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const {
    locale,
    permissions,
    preferences,
    activeSession,
    startTour,
    startPageTour,
    startPresentationMode,
    resumeLatestTour,
    updatePreferences,
    getProgressFor,
    latestResumable,
  } = useTour();

  const primary = getPrimaryOnboardingTutorial(permissions);
  const primaryProgress = getProgressFor(primary.id);
  const isCompleted = primaryProgress?.status === "completed";

  return (
    <DM.Root>
      <DM.Trigger asChild>
        <button
          ref={triggerRef}
          type="button"
          aria-label={t("headerButton")}
          title={t("headerButton")}
          data-tour="guide-button"
          data-testid="header-guide-trigger"
          className={cn(
            "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-control border px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            activeSession
              ? "border-brand bg-brand text-brand-foreground"
              : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <GraduationCapIcon className="size-4 shrink-0" aria-hidden />
          <span className="hidden whitespace-nowrap xl:inline">{t("headerShort")}</span>
        </button>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content
          align="end"
          sideOffset={8}
          data-testid="guide-header-menu"
          className="z-[var(--z-popover)] w-64 rounded-panel border bg-popover p-1.5 shadow-lg"
        >
          <div className="px-2.5 py-1.5">
            <p className="text-xs font-semibold">{t("brand")}</p>
          </div>
          <DM.Separator className="my-1 h-px bg-border" />

          <DM.Item
            className={itemCls}
            data-testid="guide-menu-start-app"
            onSelect={() => startTour(primary.id, { mode: "interactive", triggerEl: triggerRef.current })}
          >
            <PlayIcon className="size-3.5 text-brand" aria-hidden />
            <span>{t("menu.startAppTour")}</span>
          </DM.Item>

          <DM.Item
            className={itemCls}
            data-testid="guide-menu-tour-page"
            onSelect={() => startPageTour(triggerRef.current)}
          >
            <CompassIcon className="size-3.5 text-muted-foreground" aria-hidden />
            <span>{t("menu.tourThisPage")}</span>
          </DM.Item>

          {latestResumable ? (
            <DM.Item
              className={itemCls}
              data-testid="guide-menu-resume"
              onSelect={() => resumeLatestTour(triggerRef.current)}
            >
              <RotateCcwIcon className="size-3.5 text-brand" aria-hidden />
              <span>{t("menu.resumeTutorial")}</span>
            </DM.Item>
          ) : null}

          {isCompleted ? (
            <DM.Item
              className={itemCls}
              data-testid="guide-menu-restart"
              onSelect={() => startTour(primary.id, { mode: "interactive", resume: false, triggerEl: triggerRef.current })}
            >
              <RotateCcwIcon className="size-3.5 text-muted-foreground" aria-hidden />
              <span>{t("menu.restartCompleted")}</span>
            </DM.Item>
          ) : null}

          <DM.Item
            className={itemCls}
            data-testid="guide-menu-presentation"
            onSelect={() => startPresentationMode(triggerRef.current)}
          >
            <PresentationIcon className="size-3.5 text-muted-foreground" aria-hidden />
            <span>{t("menu.presentationMode")}</span>
          </DM.Item>

          <DM.Separator className="my-1 h-px bg-border" />

          <DM.Item
            className={itemCls}
            data-testid="guide-menu-training-center"
            onSelect={() => router.push(`/${locale}/app/training`)}
          >
            <BookOpenIcon className="size-3.5 text-muted-foreground" aria-hidden />
            <span>{t("menu.trainingCenter")}</span>
          </DM.Item>

          <DM.Item
            className={cn(itemCls, "justify-between")}
            data-testid="guide-menu-narration"
            onSelect={() => void updatePreferences({ narrationEnabled: !preferences.narrationEnabled })}
          >
            <span className="flex items-center gap-2.5">
              {preferences.narrationEnabled ? (
                <Volume2Icon className="size-3.5 text-brand" aria-hidden />
              ) : (
                <VolumeXIcon className="size-3.5 text-muted-foreground" aria-hidden />
              )}
              <span>{t("menu.voiceNarration")}</span>
            </span>
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold">
              {preferences.narrationEnabled ? t("menu.narrationOn") : t("menu.narrationOff")}
            </span>
          </DM.Item>
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}
