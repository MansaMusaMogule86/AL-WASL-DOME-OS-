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
  range: DashboardRange;
  onRangeChange: (range: DashboardRange) => void;
  refreshing: boolean;
  onRefresh: () => void;
  canCreateBooking: boolean;
  canViewAcademies: boolean;
  onQuickCreateBooking: () => void;
}

const RANGES: readonly DashboardRange[] = ["7d", "30d", "90d"];

/**
 * Panoramic Al Wasl Dome interior hero banner (132px-148px height).
 * Balanced scrim keeps the curved roof, lights, and green turf clearly visible
 * while guaranteeing crisp white heading contrast in both light and dark themes.
 */
export function DashboardHero({
  locale,
  range,
  onRangeChange,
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
      className="relative isolate min-h-[128px] overflow-hidden rounded-panel border border-border/80 bg-[#090909] text-white sm:min-h-[144px]"
    >
      <Image
        src={DOME_HERO_IMAGE}
        alt=""
        fill
        priority
        sizes="(max-width: 1280px) 100vw, 1440px"
        className="object-cover object-[center_58%]"
      />
      {/* Balanced directional scrim: preserves roof lighting & green turf while ensuring >= 7:1 text contrast */}
      <div
        aria-hidden
        className="absolute inset-0 bg-gradient-to-r from-[#090909]/85 via-[#090909]/40 to-[#090909]/65 rtl:bg-gradient-to-l"
      />
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#090909]/80 to-transparent"
      />
      <span aria-hidden className="absolute inset-x-0 top-0 h-0.5 bg-brand" />

      <div className="relative z-10 flex min-h-[128px] flex-col justify-between gap-3 p-4 sm:min-h-[144px] sm:flex-row sm:items-end sm:px-5 sm:py-4">
        <div className="grid min-w-0 gap-1">
          <h1 id="exec-hero-title" className="text-[26px] font-bold leading-tight tracking-tight text-white sm:text-[28px]">
            {t("hero.title")}
          </h1>
          <p className="max-w-lg text-[13px] text-white/85">
            {t("hero.subtitle")}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={t("hero.rangeLabel")}
            className="inline-flex items-center rounded-control border border-white/20 bg-black/55 p-0.5 backdrop-blur-xs"
          >
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onRangeChange(r)}
                aria-pressed={range === r}
                className={cn(
                  "h-7 rounded-[4px] px-2.5 text-xs font-medium transition-colors",
                  range === r ? "bg-brand text-brand-foreground" : "text-white/85 hover:bg-white/10 hover:text-white",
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
            className="inline-flex h-8 w-8 items-center justify-center rounded-control border border-white/20 bg-black/55 text-white/90 backdrop-blur-xs hover:bg-white/15 disabled:opacity-50"
          >
            <RefreshCwIcon className={cn("size-3.5", refreshing && "animate-spin")} aria-hidden />
          </button>

          {canViewAcademies ? (
            <Link
              href={`/${locale}/app/academies/directory`}
              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-control border border-white/20 bg-black/55 px-3 text-xs font-medium text-white backdrop-blur-xs hover:bg-white/15"
            >
              <GraduationCapIcon className="size-3.5 text-brand" aria-hidden />
              {t("hero.academies")}
            </Link>
          ) : null}

          {canCreateBooking ? (
            <Button type="button" variant="brand" size="sm" onClick={onQuickCreateBooking} className="h-8 gap-1.5 whitespace-nowrap text-xs font-semibold">
              <CalendarPlusIcon className="size-3.5" aria-hidden />
              {t("hero.newBooking")}
            </Button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
