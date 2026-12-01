"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AffiliateOverviewWidget, TopAffiliatesWidget, UpcomingGamesWidget } from "@/components/dashboard/executive/CommercialWidgets";
import { DashboardHero } from "@/components/dashboard/executive/DashboardHero";
import { ExecutiveKpiGrid } from "@/components/dashboard/executive/ExecutiveKpiGrid";
import { IntelligencePanel } from "@/components/dashboard/executive/IntelligencePanel";
import { LiveBookingCalendar, type CreateBookingDraft } from "@/components/dashboard/executive/LiveBookingCalendar";
import { LivePitchStatus } from "@/components/dashboard/executive/LivePitchStatus";
import { RevenueTrendChart } from "@/components/dashboard/executive/RevenueTrendChart";
import { formatDateTime } from "@/lib/dates";
import type { CalendarSnapshot, DashboardRange, ExecutiveDashboardData } from "@/modules/dashboard/server/executive";

export interface ExecutiveDashboardProps {
  locale: "en" | "ar";
  initialData: ExecutiveDashboardData;
  permissions: {
    canCreateBooking: boolean;
    canModifyBooking: boolean;
    canCancelBooking: boolean;
    canViewAcademies: boolean;
    canManageAcademies: boolean;
    canViewAudit: boolean;
    isOwner: boolean;
  };
}

/**
 * Master Executive Dashboard — 12-column desktop operational grid:
 * - Row 1: Panoramic Dome Hero (12 cols)
 * - Row 2: Six Executive KPI Cards (12 cols)
 * - Row 3: Live Booking Calendar (7 cols) BESIDE Live Pitch Status + Booked Value Trend (5 cols)
 * - Row 4: Upcoming Games & Events, Affiliate Program, Top Affiliates (3 x 4 cols)
 * - Independent collapsible right-side Al Wasl Intelligence panel (auto-collapses below 2xl).
 */
export function ExecutiveDashboard({ locale, initialData, permissions }: ExecutiveDashboardProps) {
  const t = useTranslations("executive");
  const router = useRouter();
  const [liveCalendar, setLiveCalendar] = useState<{ baseGen: string; snapshot: CalendarSnapshot } | null>(null);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [selectedResourceFilter, setSelectedResourceFilter] = useState<string>("all");
  const [createDraft, setCreateDraft] = useState<CreateBookingDraft | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const calendarSectionRef = useRef<HTMLDivElement>(null);
  const pitchSectionRef = useRef<HTMLDivElement>(null);

  const calendar = liveCalendar && liveCalendar.baseGen === initialData.generatedAt ? liveCalendar.snapshot : initialData.calendar;
  const lastUpdatedIso = calendar.generatedAt;

  const fetchCalendar = useCallback(
    async (date: string, view: "day" | "week") => {
      setCalendarLoading(true);
      try {
        const res = await fetch(
          `/api/v1/dashboard/calendar?date=${encodeURIComponent(date)}&view=${encodeURIComponent(view)}`,
          { cache: "no-store" },
        );
        if (res.ok) {
          const body = (await res.json()) as { data?: CalendarSnapshot };
          if (body.data) {
            setLiveCalendar({ baseGen: initialData.generatedAt, snapshot: body.data });
          }
        }
      } finally {
        setCalendarLoading(false);
      }
    },
    [initialData.generatedAt],
  );

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchCalendar(calendar.date, calendar.view);
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [calendar.date, calendar.view, fetchCalendar]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await fetchCalendar(calendar.date, calendar.view);
      router.refresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleRangeChange = (nextRange: DashboardRange) => {
    router.push(`/${locale}/app?range=${nextRange}&date=${calendar.date}`);
  };

  /** Opens the create dialog for at least the resource's minimum booking duration (a single 30-min slot is often too short). */
  const openDraft = (draft: CreateBookingDraft | null) => {
    if (!draft) return setCreateDraft(null);
    const res = calendar.resources.find((r) => r.id === draft.resourceId) ?? initialData.calendar.resources.find((r) => r.id === draft.resourceId);
    const minEnd = Date.parse(draft.start) + (res?.minDurationMinutes ?? 0) * 60_000;
    setCreateDraft(Date.parse(draft.end) < minEnd ? { ...draft, end: new Date(minEnd).toISOString() } : draft);
  };

  const handleQuickCreateBooking = () => {
    const firstOpen = initialData.liveResources.find((r) => r.nextAvailableSlot);
    if (firstOpen?.nextAvailableSlot) {
      openDraft({
        resourceId: firstOpen.id,
        start: firstOpen.nextAvailableSlot.start,
        end: firstOpen.nextAvailableSlot.end,
      });
    } else {
      calendarSectionRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  };

  const handleBookResource = (resourceId: string, start?: string, end?: string) => {
    if (start && end) {
      openDraft({ resourceId, start, end });
    } else {
      setSelectedResourceFilter(resourceId);
      calendarSectionRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  };

  const handleInspectResource = (resourceId: string) => {
    setSelectedResourceFilter(resourceId);
    calendarSectionRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const lastUpdatedLabel = formatDateTime(new Date(lastUpdatedIso), locale, undefined, { timeStyle: "short" });

  return (
    <div className="flex w-full min-w-0 items-start gap-3.5">
      {/* Central 12-column Executive Workspace */}
      <div className="grid min-w-0 flex-1 grid-cols-12 gap-3.5">
        {/* ROW 1: Panoramic Hero */}
        <div className="col-span-12 min-w-0">
          <DashboardHero
            locale={locale}
            range={initialData.range}
            onRangeChange={handleRangeChange}
            refreshing={refreshing || calendarLoading}
            onRefresh={handleRefresh}
            canCreateBooking={permissions.canCreateBooking}
            canViewAcademies={permissions.canViewAcademies}
            onQuickCreateBooking={handleQuickCreateBooking}
          />
        </div>

        {/* ROW 2: Six Executive KPI Cards */}
        <div className="col-span-12 min-w-0">
          <ExecutiveKpiGrid locale={locale} data={initialData} />
        </div>

        {/* ROW 3: Live Booking Calendar (left 7 cols) BESIDE Pitch Status + Revenue Chart (right 5 cols) — aligned top & bottom */}
        <div ref={calendarSectionRef} className="col-span-12 flex min-w-0 flex-col xl:col-span-7">
          <LiveBookingCalendar
            locale={locale}
            snapshot={calendar}
            today={initialData.today}
            academies={initialData.academies}
            canCreateBooking={permissions.canCreateBooking}
            canModifyBooking={permissions.canModifyBooking}
            canCancelBooking={permissions.canCancelBooking}
            selectedResourceFilter={selectedResourceFilter}
            onResourceFilterChange={setSelectedResourceFilter}
            onNavigateDate={(date, view) => void fetchCalendar(date, view)}
            loading={calendarLoading}
            createDraft={createDraft}
            onOpenCreateDraft={openDraft}
            onBookingMutated={() => void handleRefresh()}
          />
        </div>

        <div ref={pitchSectionRef} className="col-span-12 flex min-w-0 flex-col gap-3.5 xl:col-span-5">
          <LivePitchStatus
            resources={initialData.liveResources}
            academies={initialData.academies}
            locale={locale}
            selectedResourceId={selectedResourceFilter}
            canCreateBooking={permissions.canCreateBooking}
            onBookResource={handleBookResource}
            onSelectCalendarResource={handleInspectResource}
          />
          <RevenueTrendChart
            locale={locale}
            range={initialData.range}
            onRangeChange={handleRangeChange}
            currency={initialData.trend.currency}
            points={initialData.trend.points}
            totalMinor={initialData.trend.totalMinor}
            growthPct={initialData.trend.growthPct}
          />
        </div>

        {/* ROW 4: Bottom Commercial Widgets (equal 3 x 4 cols) */}
        <div className="col-span-12 min-w-0 lg:col-span-4">
          <UpcomingGamesWidget
            locale={locale}
            games={initialData.upcomingGamesAndEvents}
            academies={initialData.academies}
          />
        </div>
        <div className="col-span-12 min-w-0 lg:col-span-4">
          <AffiliateOverviewWidget locale={locale} summary={initialData.affiliates} />
        </div>
        <div className="col-span-12 min-w-0 lg:col-span-4">
          <TopAffiliatesWidget locale={locale} summary={initialData.affiliates} />
        </div>

        {/* Compact sync footer */}
        <div className="col-span-12 flex items-center justify-between text-[11px] text-muted-foreground">
          <span dir="ltr">{initialData.today} · {t("hero.dubaiTime")}</span>
          <span>{t("hero.syncedAt", { time: lastUpdatedLabel })}</span>
        </div>
      </div>

      {/* Dedicated Right-Side Al Wasl Intelligence Panel / Drawer (controlled via global header & sidebar) */}
      <IntelligencePanel
        locale={locale}
        data={initialData}
        canCreateBooking={permissions.canCreateBooking}
        canManageAcademies={permissions.canManageAcademies}
        canViewAudit={permissions.canViewAudit}
        isOwner={permissions.isOwner}
        onQuickCreateBooking={handleQuickCreateBooking}
        onFocusOccupancy={() => pitchSectionRef.current?.scrollIntoView({ behavior: "smooth" })}
      />
    </div>
  );
}
