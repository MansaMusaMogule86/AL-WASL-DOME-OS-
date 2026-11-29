"use client";

import { PlayIcon, RotateCcwIcon, SparklesIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTour } from "@/components/guide/tour-provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { getPrimaryOnboardingTutorial } from "@/modules/guide/registry";

/**
 * First-login welcome dialog shown only after authentication + MFA verification.
 * Respects permanent dismissal for the current tutorial version and never forces
 * experienced employees to repeat completed onboarding.
 */
export function TourWelcomeDialog() {
  const t = useTranslations("guide");
  const tc = useTranslations("common");
  const {
    welcomeOpen,
    setWelcomeOpen,
    permissions,
    startTour,
    resumeLatestTour,
    dismissWelcomePermanently,
    latestResumable,
  } = useTour();

  const primary = getPrimaryOnboardingTutorial(permissions);

  return (
    <Dialog
      open={welcomeOpen}
      onOpenChange={(open) => {
        if (!open) void dismissWelcomePermanently();
        else setWelcomeOpen(true);
      }}
    >
      <DialogContent
        title={t("welcome.heading")}
        description={t("welcome.description")}
        closeLabel={tc("close")}
        data-testid="guide-welcome-dialog"
        className="max-w-md border-brand/40"
      >
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand/40 bg-brand/15 px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
            <SparklesIcon className="size-3 text-brand" aria-hidden />
            {t("welcome.badge")}
          </span>
        </div>

        <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button
            type="button"
            variant="brand"
            data-testid="guide-welcome-start"
            onClick={() => startTour(primary.id, { mode: "interactive" })}
            className="flex-1 gap-1.5 font-semibold"
          >
            <PlayIcon className="size-4" aria-hidden />
            <span>{t("welcome.startTour")}</span>
          </Button>

          {latestResumable ? (
            <Button
              type="button"
              variant="outline"
              data-testid="guide-welcome-resume"
              onClick={() => resumeLatestTour()}
              className="gap-1.5"
            >
              <RotateCcwIcon className="size-4" aria-hidden />
              <span>{t("welcome.resumeTraining")}</span>
            </Button>
          ) : null}

          <Button
            type="button"
            variant="ghost"
            data-testid="guide-welcome-explore"
            onClick={() => void dismissWelcomePermanently()}
            className="text-muted-foreground hover:text-foreground"
          >
            {t("welcome.exploreOwn")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
