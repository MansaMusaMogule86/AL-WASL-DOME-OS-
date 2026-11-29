"use client";

import { CalendarPlusIcon, GraduationCapIcon, RefreshCwIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DashboardRange } from "@/modules/dashboard/server/executive";

export const DOME_HERO_IMAGE = "/branding/facilities/al-wasl-dome-interior.webp";

export interface DashboardHeroProps {
  locale: "en" | "ar";
  today: string;
  range: DashboardRange;
  onRangeChange: (range: DashboardRange) => void;
  lastUpdatedLabel: string;
  refreshing: boolean;
  onRefresh: () => void;
  canCreateBooking: boolean;
  canViewAcademies: boolean;
  onQuickCreateBooking: () => void;
}

const RANGES: readonly DashboardRange[] = ["7d", "30d", "90d"];

/**
 * Panoramic Al Wasl Dome interior hero banner (156px-176px height, full workspace width).
 * Maintains a dark gradient scrim in both light and dark themes so white typography stays
 * high-contrast while showcasing the real indoor football facility.
 */
export function DashboardHero({
  locale,
  today,
  range,
  onRangeChange,
  lastUpdatedLabel,
  refreshing,
  onRefresh,
  canCreateBooking,
  canViewAcademies,
  onQuickCreateBooking,
}: DashboardHeroProps) {
  const t = useTranslations("executive");

  return (
    <section
      aria-labelledby="exec-hero-title"
      className="relative isolate min-h-[156px] overflow-hidden rounded-panel border border-border/80 bg-[#090909] text-white sm:min-h-[168px]"
    >
      <Image
        src={DOME_HERO_IMAGE}
        alt=""
        fill
        priority
        sizes="(max-width: 1280px) 100vw, 1400px"
        className="object-cover object-center"
      />
      {/* Dark gradient scrim for text readability in both themes + smooth bottom transition */}
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-r from-[#090909]/92 via-[#090909]/72 to-[#090909]/55 rtl:bg-gradient-to-l"
      />
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[#090909]/85 to-transparent"
      />
      {/* Restrained Al Wasl yellow top accent line */}
      <span aria-hidden className="absolute inset-x-0 top-0 h-0.5 bg-brand" />

      <div className="relative z-10 flex min-h-[156px] flex-col justify-between gap-4 p-4 sm:min-h-[168px] sm:flex-row sm:items-end sm:p-5">
        <div className="grid gap-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-white/80">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/45 px-2.5 py-0.5 font-mono tabular backdrop-blur-xs" dir="ltr">
              <span className="size-1.5 rounded-full bg-status-available" aria-hidden />
              {today} · {t("hero.dubaiTime")}
            </span>
            <span className="text-white/70">
              {t("hero.syncedAt", { time: lastUpdatedLabel })}
            </span>
          </div>
          <h1 id="exec-hero-title" className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
            {t("hero.title")}
          </h1>
          <p className="max-w-xl text-sm text-white/80">
            {t("hero.subtitle")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Date range segmented control */}
          <div
            role="group"
            aria-label={t("hero.rangeLabel")}
            className="inline-flex items-center rounded-control border border-white/15 bg-black/55 p-0.5 backdrop-blur-xs"
          >
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onRangeChange(r)}
                aria-pressed={range === r}
                className={cn(
                  "h-7 rounded-[4px] px-2.5 text-xs font-medium transition-colors",
                  range === r
                    ? "bg-brand text-brand-foreground"
                    : "text-white/80 hover:bg-white/10 hover:text-white",
                )}
              >
                {t(`hero.ranges.${r}`)}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            aria-label={t("hero.refresh")}
            title={t("hero.refresh")}
            className="inline-flex h-8 w-8 items-center justify-center rounded-control border border-white/15 bg-black/55 text-white/85 backdrop-blur-xs hover:bg-white/15 hover:text-white disabled:opacity-50"
          >
            <RefreshCwIcon className={cn("size-3.5", refreshing && "animate-spin")} aria-hidden />
          </button>

          {canViewAcademies ? (
            <Link
              href={`/${locale}/app/academies/directory`}
              className="inline-flex h-8 items-center gap-1.5 rounded-control border border-white/20 bg-black/55 px-3 text-xs font-medium text-white backdrop-blur-xs hover:bg-white/15"
            >
              <GraduationCapIcon className="size-3.5 text-brand" aria-hidden />
              {t("hero.academies")}
            </Link>
          ) : null}

          {canCreateBooking ? (
            <Button type="button" variant="brand" size="sm" onClick={onQuickCreateBooking} className="h-8 gap-1.5 text-xs font-semibold">
              <CalendarPlusIcon className="size-3.5" aria-hidden />
              {t("hero.newBooking")}
            </Button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
