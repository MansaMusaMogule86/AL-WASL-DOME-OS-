"use client";

import "driver.js/dist/driver.css";
import { driver, type Driver } from "driver.js";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  SparklesIcon,
  Volume2Icon,
  VolumeXIcon,
  XIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useIntelligence } from "@/components/dashboard/intelligence-context";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { isNarrationSupported, speakNarration, stopNarration } from "@/modules/guide/narration";
import {
  canStartTutorial,
  filterAuthorizedSteps,
  getPageTutorial,
  getPrimaryOnboardingTutorial,
  getTutorialById,
} from "@/modules/guide/registry";
import {
  GUIDE_WELCOME_VERSION,
  type GuideMode,
  type GuideStatePayload,
  type GuideStatus,
  type TourStepDefinition,
  type TutorialDefinition,
  type TutorialPreferences,
  type TutorialProgressRecord,
} from "@/modules/guide/types";

interface ActiveTourSession {
  tutorial: TutorialDefinition;
  steps: TourStepDefinition[];
  stepIndex: number;
  mode: GuideMode;
  paused: boolean;
  startedAtMs: number;
  completedStepIds: Set<string>;
  skippedStepIds: Set<string>;
}

export interface TourContextValue {
  locale: "en" | "ar";
  permissions: ReadonlySet<string>;
  progress: TutorialProgressRecord[];
  preferences: TutorialPreferences;
  activeSession: ActiveTourSession | null;
  welcomeOpen: boolean;
  setWelcomeOpen: (open: boolean) => void;
  startTour: (tutorialId: string, opts?: { mode?: GuideMode; resume?: boolean; triggerEl?: HTMLElement | null }) => void;
  startPageTour: (triggerEl?: HTMLElement | null) => void;
  startPresentationMode: (triggerEl?: HTMLElement | null) => void;
  resumeLatestTour: (triggerEl?: HTMLElement | null) => void;
  stopTour: (status?: "skipped" | "dismissed" | "completed") => void;
  nextStep: () => void;
  prevStep: () => void;
  togglePause: () => void;
  restartActiveTour: () => void;
  dismissWelcomePermanently: () => Promise<void>;
  updatePreferences: (patch: Partial<TutorialPreferences>) => Promise<void>;
  getProgressFor: (tutorialId: string) => TutorialProgressRecord | undefined;
  latestResumable: TutorialProgressRecord | undefined;
}

const TourContext = createContext<TourContextValue | null>(null);

const DEFAULT_PREFS: TutorialPreferences = {
  dismissedWelcomeVersion: null,
  narrationEnabled: false,
  narrationRate: 1.0,
  narrationVoice: null,
  autoAdvanceSeconds: 6,
};

function isVisibleElement(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
}

function waitForTarget(selector: string, timeoutMs: number, signal: AbortSignal): Promise<HTMLElement | null> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve(null);
    const existing = document.querySelector(selector);
    if (isVisibleElement(existing)) return resolve(existing);

    let done = false;
    const finish = (el: HTMLElement | null) => {
      if (done) return;
      done = true;
      observer.disconnect();
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      resolve(el);
    };
    const onAbort = () => finish(null);
    signal.addEventListener("abort", onAbort, { once: true });

    const observer = new MutationObserver(() => {
      const candidate = document.querySelector(selector);
      if (isVisibleElement(candidate)) finish(candidate);
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });

    const timer = setTimeout(() => {
      const candidate = document.querySelector(selector);
      finish(isVisibleElement(candidate) ? candidate : null);
    }, timeoutMs);
  });
}

function computePopoverPosition(rect: DOMRect | null, placement: string, isRtl: boolean) {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const width = Math.min(360, vw - 24);
  const estHeight = 250;
  const margin = 14;

  if (!rect || placement === "over") {
    return {
      top: Math.max(margin, Math.round((vh - estHeight) / 2)),
      left: Math.max(margin, Math.round((vw - width) / 2)),
      width,
      centered: true,
    };
  }

  let pref = placement;
  if (isRtl && pref === "left") pref = "right";
  else if (isRtl && pref === "right") pref = "left";

  let top = rect.bottom + margin;
  let left = rect.left;

  if (pref === "top") {
    top = rect.top - estHeight - margin;
    if (top < margin) top = rect.bottom + margin;
  } else if (pref === "right") {
    left = rect.right + margin;
    top = rect.top;
    if (left + width > vw - margin) {
      left = rect.left - width - margin;
    }
  } else if (pref === "left") {
    left = rect.left - width - margin;
    top = rect.top;
    if (left < margin) {
      left = rect.right + margin;
    }
  }

  // Clamp strictly inside visible viewport
  left = Math.max(margin, Math.min(vw - width - margin, left));
  top = Math.max(margin, Math.min(vh - estHeight - margin, top));

  return { top: Math.round(top), left: Math.round(left), width, centered: false };
}

export function TourProvider({
  locale,
  permissionList,
  initialGuideState,
  children,
}: {
  locale: "en" | "ar";
  permissionList: string[];
  initialGuideState: GuideStatePayload;
  children: ReactNode;
}) {
  const t = useTranslations("guide");
  const router = useRouter();
  const pathname = usePathname();
  const intelligence = useIntelligence();

  const permissions = useMemo(() => new Set(permissionList), [permissionList]);
  const [progress, setProgress] = useState<TutorialProgressRecord[]>(initialGuideState.progress);
  const [preferences, setPreferences] = useState<TutorialPreferences>({
    ...DEFAULT_PREFS,
    ...initialGuideState.preferences,
  });
  const [activeSession, setActiveSession] = useState<ActiveTourSession | null>(null);
  const [targetMissing, setTargetMissing] = useState(false);
  const [actionDone, setActionDone] = useState(false);
  const [popoverCoords, setPopoverCoords] = useState<{ top: number; left: number; width: number; centered: boolean }>({
    top: 120,
    left: 120,
    width: 360,
    centered: true,
  });

  const driverRef = useRef<Driver | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const primaryOnboarding = useMemo(() => getPrimaryOnboardingTutorial(permissions), [permissions]);
  const primaryProgress = useMemo(
    () => progress.find((p) => p.tutorialId === primaryOnboarding.id && p.tutorialVersion === primaryOnboarding.version),
    [progress, primaryOnboarding],
  );
  const latestResumable = useMemo(() => progress.find((p) => p.status === "in_progress"), [progress]);

  // Show welcome dialog on first authenticated + MFA visit to /app unless dismissed or already completed
  const shouldAutoWelcome =
    preferences.dismissedWelcomeVersion !== GUIDE_WELCOME_VERSION &&
    primaryProgress?.status !== "completed" &&
    primaryProgress?.status !== "dismissed" &&
    (pathname === `/${locale}/app` || pathname === `/${locale}/app/`);

  const [welcomeOpen, setWelcomeOpen] = useState<boolean>(shouldAutoWelcome);

  const persistProgress = useCallback(
    async (
      tutorial: TutorialDefinition,
      status: GuideStatus,
      stepIndex: number,
      completedStepIds: string[],
      skippedStepIds: string[],
      durationSeconds?: number,
    ) => {
      const optimistic: TutorialProgressRecord = {
        tutorialId: tutorial.id,
        tutorialVersion: tutorial.version,
        status,
        currentStepIndex: stepIndex,
        completedStepIds,
        skippedStepIds,
        startedAt: new Date().toISOString(),
        lastActivityAt: new Date().toISOString(),
        completedAt: status === "completed" ? new Date().toISOString() : null,
        durationSeconds: durationSeconds ?? null,
      };
      setProgress((prev) => {
        const rest = prev.filter((p) => !(p.tutorialId === tutorial.id && p.tutorialVersion === tutorial.version));
        return [optimistic, ...rest];
      });
      try {
        await fetch("/api/v1/guide/progress", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tutorialId: tutorial.id,
            tutorialVersion: tutorial.version,
            status,
            currentStepIndex: stepIndex,
            completedStepIds,
            skippedStepIds,
            durationSeconds: durationSeconds ?? null,
          }),
        });
      } catch {
        /* non-blocking persistence failure */
      }
    },
    [],
  );

  const updatePreferences = useCallback(async (patch: Partial<TutorialPreferences>) => {
    setPreferences((prev) => ({ ...prev, ...patch }));
    if (patch.narrationEnabled === false) stopNarration();
    try {
      await fetch("/api/v1/guide/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
    } catch {
      /* non-blocking */
    }
  }, []);

  const dismissWelcomePermanently = useCallback(async () => {
    setWelcomeOpen(false);
    await updatePreferences({ dismissedWelcomeVersion: GUIDE_WELCOME_VERSION });
  }, [updatePreferences]);

  const cleanupDriver = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    stopNarration();
    if (driverRef.current) {
      try {
        driverRef.current.destroy();
      } catch {
        /* ignore */
      }
      driverRef.current = null;
    }
  }, []);

  const restoreFocus = useCallback(() => {
    const el = triggerRef.current;
    if (el && el.isConnected) {
      requestAnimationFrame(() => el.focus());
    }
  }, []);

  const stopTour = useCallback(
    (finalStatus: "skipped" | "dismissed" | "completed" = "dismissed") => {
      cleanupDriver();
      setActiveSession((curr) => {
        if (curr) {
          const durationSeconds = Math.max(1, Math.round((Date.now() - curr.startedAtMs) / 1000));
          const step = curr.steps[curr.stepIndex];
          const skipped = new Set(curr.skippedStepIds);
          if (finalStatus === "skipped" && step) skipped.add(step.id);
          void persistProgress(
            curr.tutorial,
            finalStatus,
            curr.stepIndex,
            Array.from(curr.completedStepIds),
            Array.from(skipped),
            durationSeconds,
          );
        }
        return null;
      });
      setTargetMissing(false);
      setActionDone(false);
      restoreFocus();
    },
    [cleanupDriver, persistProgress, restoreFocus],
  );

  const startTour = useCallback(
    (tutorialId: string, opts?: { mode?: GuideMode; resume?: boolean; triggerEl?: HTMLElement | null }) => {
      const tutorial = getTutorialById(tutorialId);
      if (!tutorial || !canStartTutorial(tutorial, permissions)) return;
      const steps = filterAuthorizedSteps(tutorial, permissions);
      if (steps.length === 0) return;

      if (opts?.triggerEl) triggerRef.current = opts.triggerEl;
      setWelcomeOpen(false);
      cleanupDriver();

      const existing = progress.find((p) => p.tutorialId === tutorial.id && p.tutorialVersion === tutorial.version);
      const startIndex =
        opts?.resume && existing && existing.status === "in_progress"
          ? Math.min(existing.currentStepIndex, steps.length - 1)
          : 0;
      const mode: GuideMode = opts?.mode ?? tutorial.modes[0] ?? "interactive";

      const completed = new Set<string>(opts?.resume && existing ? existing.completedStepIds : []);
      const skipped = new Set<string>(opts?.resume && existing ? existing.skippedStepIds : []);

      setActiveSession({
        tutorial,
        steps,
        stepIndex: startIndex,
        mode,
        paused: false,
        startedAtMs: Date.now(),
        completedStepIds: completed,
        skippedStepIds: skipped,
      });

      void persistProgress(tutorial, "in_progress", startIndex, Array.from(completed), Array.from(skipped));
    },
    [permissions, progress, cleanupDriver, persistProgress],
  );

  const startPageTour = useCallback(
    (triggerEl?: HTMLElement | null) => {
      const tut = getPageTutorial(pathname, locale, permissions);
      if (tut) startTour(tut.id, { mode: "interactive", triggerEl });
    },
    [pathname, locale, permissions, startTour],
  );

  const startPresentationMode = useCallback(
    (triggerEl?: HTMLElement | null) => {
      const full = getTutorialById("executive-full-walkthrough");
      if (full && canStartTutorial(full, permissions)) {
        startTour(full.id, { mode: "presentation", triggerEl });
        return;
      }
      startTour(primaryOnboarding.id, { mode: "presentation", triggerEl });
    },
    [permissions, primaryOnboarding.id, startTour],
  );

  const resumeLatestTour = useCallback(
    (triggerEl?: HTMLElement | null) => {
      if (latestResumable) {
        startTour(latestResumable.tutorialId, { resume: true, triggerEl });
      } else {
        startTour(primaryOnboarding.id, { mode: "interactive", triggerEl });
      }
    },
    [latestResumable, primaryOnboarding.id, startTour],
  );

  const nextStep = useCallback(() => {
    setActiveSession((curr) => {
      if (!curr) return null;
      const currentStep = curr.steps[curr.stepIndex];
      const completed = new Set(curr.completedStepIds);
      if (currentStep) completed.add(currentStep.id);

      if (curr.stepIndex + 1 >= curr.steps.length) {
        const durationSeconds = Math.max(1, Math.round((Date.now() - curr.startedAtMs) / 1000));
        void persistProgress(
          curr.tutorial,
          "completed",
          curr.stepIndex,
          Array.from(completed),
          Array.from(curr.skippedStepIds),
          durationSeconds,
        );
        cleanupDriver();
        restoreFocus();
        return null;
      }

      const nextIdx = curr.stepIndex + 1;
      void persistProgress(
        curr.tutorial,
        "in_progress",
        nextIdx,
        Array.from(completed),
        Array.from(curr.skippedStepIds),
      );
      return { ...curr, stepIndex: nextIdx, completedStepIds: completed };
    });
  }, [cleanupDriver, persistProgress, restoreFocus]);

  const prevStep = useCallback(() => {
    setActiveSession((curr) => {
      if (!curr || curr.stepIndex <= 0) return curr;
      const prevIdx = curr.stepIndex - 1;
      void persistProgress(
        curr.tutorial,
        "in_progress",
        prevIdx,
        Array.from(curr.completedStepIds),
        Array.from(curr.skippedStepIds),
      );
      return { ...curr, stepIndex: prevIdx };
    });
  }, [persistProgress]);

  const togglePause = useCallback(() => {
    setActiveSession((curr) => (curr ? { ...curr, paused: !curr.paused } : null));
  }, []);

  const restartActiveTour = useCallback(() => {
    setActiveSession((curr) => {
      if (!curr) return null;
      return {
        ...curr,
        stepIndex: 0,
        paused: false,
        startedAtMs: Date.now(),
        completedStepIds: new Set(),
        skippedStepIds: new Set(),
      };
    });
  }, []);

  const activeStep: TourStepDefinition | null = activeSession ? (activeSession.steps[activeSession.stepIndex] ?? null) : null;

  // Step execution effect: route navigation, safe actions, Driver.js spotlight, interactive listener, narration
  useEffect(() => {
    if (!activeSession || !activeStep) {
      cleanupDriver();
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    stopNarration();

    const targetRoute = `/${locale}${activeStep.route}`;
    const normalizedPath = pathname.endsWith("/") && pathname.length > 1 ? pathname.slice(0, -1) : pathname;

    if (normalizedPath !== targetRoute) {
      router.push(targetRoute);
      return;
    }

    // Execute explicit allowlisted safe action if defined
    if (activeStep.safeAction === "open-intelligence") {
      intelligence.open();
    } else if (activeStep.safeAction === "close-intelligence") {
      intelligence.close(false);
    } else if (activeStep.safeAction === "scroll-top") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let interactionCleanup: (() => void) | null = null;
    let resizeHandler: (() => void) | null = null;

    void (async () => {
      setTargetMissing(false);
      setActionDone(false);

      let el: HTMLElement | null = null;
      if (activeStep.targetId) {
        el = await waitForTarget(`[data-tour="${activeStep.targetId}"]`, 3500, controller.signal);
        if (controller.signal.aborted) return;

        if (!el && activeStep.optional) {
          // Gracefully skip optional missing target
          setActiveSession((curr) => {
            if (!curr) return null;
            const skipped = new Set(curr.skippedStepIds);
            skipped.add(activeStep.id);
            if (curr.stepIndex + 1 >= curr.steps.length) {
              return null;
            }
            return { ...curr, stepIndex: curr.stepIndex + 1, skippedStepIds: skipped };
          });
          return;
        }
        if (!el) {
          setTargetMissing(true);
        }
      }

      if (controller.signal.aborted) return;

      if (!driverRef.current) {
        driverRef.current = driver({
          animate: !reducedMotion,
          smoothScroll: !reducedMotion,
          stagePadding: 6,
          stageRadius: 8,
          overlayColor: "#090909",
          overlayOpacity: 0.62,
          allowClose: false,
          popoverClass: "alwasl-driver-hidden",
          disableActiveInteraction: activeSession.mode !== "interactive" && activeSession.mode !== "practice",
        });
      }

      const updateCoords = () => {
        const rect = el ? el.getBoundingClientRect() : null;
        setPopoverCoords(computePopoverPosition(rect, activeStep.placement ?? "bottom", locale === "ar"));
      };

      if (el) {
        el.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center", inline: "nearest" });
        driverRef.current.highlight({ element: el });
        setTimeout(() => {
          if (!controller.signal.aborted) {
            driverRef.current?.refresh();
            updateCoords();
          }
        }, reducedMotion ? 20 : 220);
      } else {
        driverRef.current.destroy();
        driverRef.current = null;
        updateCoords();
      }

      resizeHandler = () => {
        driverRef.current?.refresh();
        updateCoords();
      };
      window.addEventListener("resize", resizeHandler);
      window.addEventListener("scroll", resizeHandler, { passive: true });

      // Interactive step completion listener (safe non-mutating UI events)
      if (el && activeStep.interaction && activeStep.interaction.type !== "observe") {
        const evt = activeStep.interaction.type === "change" ? "change" : "click";
        const onInteract = () => setActionDone(true);
        el.addEventListener(evt, onInteract, { once: true });
        interactionCleanup = () => el?.removeEventListener(evt, onInteract);
      }

      // Optional voice narration (never auto-enabled unless user enabled it)
      if (preferences.narrationEnabled && isNarrationSupported()) {
        const spoken = `${t(activeStep.titleKey)}. ${t(activeStep.bodyKey)}`;
        speakNarration(spoken, {
          locale,
          rate: preferences.narrationRate,
          voiceName: preferences.narrationVoice,
        });
      }

      popoverRef.current?.focus();
    })();

    return () => {
      controller.abort();
      if (interactionCleanup) interactionCleanup();
      if (resizeHandler) {
        window.removeEventListener("resize", resizeHandler);
        window.removeEventListener("scroll", resizeHandler);
      }
    };
  }, [activeSession?.tutorial.id, activeSession?.stepIndex, activeSession?.mode, pathname, locale, preferences.narrationEnabled, preferences.narrationRate, preferences.narrationVoice]);

  // Automatic & Presentation mode progression timer
  useEffect(() => {
    if (!activeSession || !activeStep) return;
    if (activeSession.mode !== "automatic" && activeSession.mode !== "presentation") return;
    if (activeSession.paused) return;

    const seconds = activeStep.autoAdvanceSeconds ?? preferences.autoAdvanceSeconds ?? 6;
    const timer = setTimeout(() => {
      nextStep();
    }, seconds * 1000);
    return () => clearTimeout(timer);
  }, [activeSession, activeStep, preferences.autoAdvanceSeconds, nextStep]);

  // Global keyboard navigation for active tour (Escape, ArrowRight, ArrowLeft)
  useEffect(() => {
    if (!activeSession) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        stopTour("dismissed");
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (locale === "ar") prevStep();
        else nextStep();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (locale === "ar") nextStep();
        else prevStep();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeSession, locale, nextStep, prevStep, stopTour]);

  const getProgressFor = useCallback(
    (tutorialId: string) => progress.find((p) => p.tutorialId === tutorialId),
    [progress],
  );

  const value = useMemo<TourContextValue>(
    () => ({
      locale,
      permissions,
      progress,
      preferences,
      activeSession,
      welcomeOpen,
      setWelcomeOpen,
      startTour,
      startPageTour,
      startPresentationMode,
      resumeLatestTour,
      stopTour,
      nextStep,
      prevStep,
      togglePause,
      restartActiveTour,
      dismissWelcomePermanently,
      updatePreferences,
      getProgressFor,
      latestResumable,
    }),
    [
      locale,
      permissions,
      progress,
      preferences,
      activeSession,
      welcomeOpen,
      startTour,
      startPageTour,
      startPresentationMode,
      resumeLatestTour,
      stopTour,
      nextStep,
      prevStep,
      togglePause,
      restartActiveTour,
      dismissWelcomePermanently,
      updatePreferences,
      getProgressFor,
      latestResumable,
    ],
  );

  const isAutoMode = activeSession?.mode === "automatic" || activeSession?.mode === "presentation";
  const isLastStep = activeSession ? activeSession.stepIndex + 1 >= activeSession.steps.length : false;
  const stepPct = activeSession ? Math.round(((activeSession.stepIndex + 1) / activeSession.steps.length) * 100) : 0;

  return (
    <TourContext.Provider value={value}>
      {children}

      {/* Portal-rendered Al Wasl Guide Popover (zero layout shift, viewport-clamped, WCAG accessible) */}
      {activeSession && activeStep && typeof document !== "undefined"
        ? createPortal(
            <>
              {/* Centered backdrop when no element spotlight is active */}
              {popoverCoords.centered ? (
                <div
                  aria-hidden
                  className="fixed inset-0 z-[61] bg-black/60 backdrop-blur-[1px]"
                />
              ) : null}

              <div
                ref={popoverRef}
                role="dialog"
                aria-modal="false"
                aria-labelledby="alwasl-guide-step-title"
                tabIndex={-1}
                data-testid="guide-popover"
                style={{
                  top: `${popoverCoords.top}px`,
                  left: `${popoverCoords.left}px`,
                  width: `${popoverCoords.width}px`,
                  zIndex: 1000000010,
                }}
                className="alwasl-guide-popover fixed flex flex-col gap-3 rounded-panel border border-brand/50 bg-surface-raised p-4 text-foreground shadow-2xl outline-none dark:bg-[#141414]"
              >
                {/* Presentation mode disclaimer banner */}
                {activeSession.mode === "presentation" ? (
                  <div className="rounded-control border border-brand/40 bg-brand/15 px-2.5 py-1.5 text-[11px] font-medium text-foreground">
                    {t("controls.presentationBanner")}
                  </div>
                ) : null}

                {/* Header: mode badge, progress, voice & close */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-control bg-brand text-brand-foreground">
                      <SparklesIcon className="size-3.5" aria-hidden />
                    </span>
                    <span className="truncate text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {t(`modes.${activeSession.mode}`)} ·{" "}
                      {t("controls.stepProgress", {
                        current: activeSession.stepIndex + 1,
                        total: activeSession.steps.length,
                      })}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {isNarrationSupported() ? (
                      <button
                        type="button"
                        onClick={() => void updatePreferences({ narrationEnabled: !preferences.narrationEnabled })}
                        title={t("controls.toggleVoice")}
                        aria-label={t("controls.toggleVoice")}
                        aria-pressed={preferences.narrationEnabled}
                        className={cn(
                          "rounded-control p-1 text-muted-foreground hover:bg-muted hover:text-foreground",
                          preferences.narrationEnabled && "bg-brand/20 text-foreground",
                        )}
                      >
                        {preferences.narrationEnabled ? (
                          <Volume2Icon className="size-3.5" aria-hidden />
                        ) : (
                          <VolumeXIcon className="size-3.5" aria-hidden />
                        )}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => stopTour("dismissed")}
                      title={t("controls.close")}
                      aria-label={t("controls.close")}
                      data-testid="guide-close-btn"
                      className="rounded-control p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <XIcon className="size-4" aria-hidden />
                    </button>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-brand transition-[width] duration-200"
                    style={{ width: `${stepPct}%` }}
                  />
                </div>

                {/* Step title & explanation */}
                <div className="grid gap-1.5">
                  <h3 id="alwasl-guide-step-title" className="text-[15px] font-semibold leading-snug">
                    {t(activeStep.titleKey)}
                  </h3>
                  <p className="text-xs leading-relaxed text-muted-foreground">{t(activeStep.bodyKey)}</p>
                  {targetMissing ? (
                    <p className="rounded-control border border-dashed bg-surface px-2.5 py-1.5 text-[11px] text-muted-foreground">
                      {t("controls.missingTarget")}
                    </p>
                  ) : null}
                  {activeStep.interaction && activeStep.interaction.type !== "observe" ? (
                    <p
                      className={cn(
                        "rounded-control border px-2.5 py-1.5 text-[11px] font-medium",
                        actionDone
                          ? "border-success/40 bg-success/10 text-success"
                          : "border-brand/40 bg-brand/10 text-foreground",
                      )}
                    >
                      {actionDone ? t("controls.actionCompleted") : t("controls.actionRequired")}
                    </p>
                  ) : null}
                </div>

                {/* Footer controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => stopTour("skipped")}
                      data-testid="guide-skip-btn"
                      className="rounded-control px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      {t("controls.skip")}
                    </button>
                    {isAutoMode ? (
                      <>
                        <button
                          type="button"
                          onClick={togglePause}
                          data-testid="guide-pause-btn"
                          className="inline-flex items-center gap-1 rounded-control border px-2 py-1 text-xs font-medium hover:bg-muted"
                        >
                          {activeSession.paused ? (
                            <>
                              <PlayIcon className="size-3" aria-hidden />
                              <span>{t("controls.resume")}</span>
                            </>
                          ) : (
                            <>
                              <PauseIcon className="size-3" aria-hidden />
                              <span>{t("controls.pause")}</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={restartActiveTour}
                          title={t("controls.restart")}
                          aria-label={t("controls.restart")}
                          className="rounded-control p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <RotateCcwIcon className="size-3.5" aria-hidden />
                        </button>
                      </>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {activeSession.stepIndex > 0 ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={prevStep}
                        data-testid="guide-prev-btn"
                        className="h-8 gap-1 px-2.5 text-xs"
                      >
                        <ChevronLeftIcon className="size-3.5 rtl:rotate-180" aria-hidden />
                        <span>{t("controls.previous")}</span>
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="brand"
                      size="sm"
                      onClick={nextStep}
                      data-testid="guide-next-btn"
                      className="h-8 gap-1 px-3 text-xs font-semibold"
                    >
                      <span>{isLastStep ? t("controls.finish") : t("controls.next")}</span>
                      {!isLastStep ? <ChevronRightIcon className="size-3.5 rtl:rotate-180" aria-hidden /> : null}
                    </Button>
                  </div>
                </div>
              </div>
            </>,
            document.body,
          )
        : null}
    </TourContext.Provider>
  );
}

export function useTour(): TourContextValue {
  const ctx = useContext(TourContext);
  if (!ctx) {
    throw new Error("useTour must be used inside TourProvider");
  }
  return ctx;
}
