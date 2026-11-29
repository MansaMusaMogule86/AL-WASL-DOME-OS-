"use client";

import { SparklesIcon } from "lucide-react";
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
import { Alert } from "@/components/ui/primitives";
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
 * Master Executive Dashboard — full-width responsive command center with live calendar sync,
 * panoramic Dome hero, 6 KPI cards, 3 indoor pitch visualizations + expandable Dome map,
 * secondary facilities, Booked Value Trend chart, commercial widgets, and collapsible AI assistant.
 */
export function ExecutiveDashboard({ locale, initialData, permissions }: ExecutiveDashboardProps) {
  const t = useTranslations("executive");
  const router = useRouter();
  const [liveCalendar, setLiveCalendar] = useState<{ baseGen: string; snapshot: CalendarSnapshot } | null>(null);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [selectedResourceFilter, setSelectedResourceFilter] = useState<string>("all");
  const [createDraft, setCreateDraft] = useState<CreateBookingDraft | null>(null);
  const [aiCollapsed, setAiCollapsed] = useState(false);
  const [aiMobileOpen, setAiMobileOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const calendarSectionRef = useRef<HTMLDivElement>(null);
  const pitchSectionRef = useRef<HTMLDivElement>(null);

  const calendar = liveCalendar && liveCalendar.baseGen === initialData.generatedAt ? liveCalendar.snapshot : initialData.calendar;
  const lastUpdatedIso = calendar.generatedAt;

  const fetchCalendar = useCallback(async (date: string, view: "day" | "week") => {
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
  }, [initialData.generatedAt]);

  // Periodic live synchronization fallback (every 60s when tab is visible)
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

  const handleQuickCreateBooking = () => {
    const firstOpen = initialData.liveResources.find((r) => r.nextAvailableSlot);
    if (firstOpen?.nextAvailableSlot) {
      setCreateDraft({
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
      setCreateDraft({ resourceId, start, end });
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
    <div className="flex w-full items-start gap-4">
      {/* Main full-width executive workspace */}
      <div className="grid min-w-0 flex-1 gap-4">
        {/* Panoramic Dome Hero */}
        <DashboardHero
          locale={locale}
          today={initialData.today}
          range={initialData.range}
          onRangeChange={handleRangeChange}
          lastUpdatedLabel={lastUpdatedLabel}
          refreshing={refreshing || calendarLoading}
          onRefresh={handleRefresh}
          canCreateBooking={permissions.canCreateBooking}
          canViewAcademies={permissions.canViewAcademies}
          onQuickCreateBooking={handleQuickCreateBooking}
        />

        {initialData.isDemo ? (
          <Alert tone="warning" className="py-2 text-xs">
            <strong className="me-1.5 font-semibold">{t("demoTitle")}:</strong>
            {t("demoBody")}
          </Alert>
        ) : null}

        {/* Six Executive KPI Cards */}
        <ExecutiveKpiGrid locale={locale} data={initialData} />

        {/* Live Booking Calendar */}
        <div ref={calendarSectionRef}>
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
            onOpenCreateDraft={setCreateDraft}
            onBookingMutated={() => void handleRefresh()}
          />
        </div>

        {/* Three Indoor Pitch Status Cards + Expandable Dome Map + Secondary Facilities */}
        <div ref={pitchSectionRef}>
          <LivePitchStatus
            resources={initialData.liveResources}
            academies={initialData.academies}
            locale={locale}
            canCreateBooking={permissions.canCreateBooking}
            onBookResource={handleBookResource}
            onSelectCalendarResource={handleInspectResource}
          />
        </div>

        {/* Booked Value Trend Chart */}
        <RevenueTrendChart
          locale={locale}
          range={initialData.range}
          onRangeChange={handleRangeChange}
          currency={initialData.trend.currency}
          points={initialData.trend.points}
          totalMinor={initialData.trend.totalMinor}
          growthPct={initialData.trend.growthPct}
        />

        {/* Bottom 3-Column Row: Upcoming Games, Affiliate Program, Top Affiliates */}
        <div className="grid gap-4 lg:grid-cols-3">
          <UpcomingGamesWidget
            locale={locale}
            games={initialData.upcomingGamesAndEvents}
            academies={initialData.academies}
          />
          <AffiliateOverviewWidget locale={locale} />
          <TopAffiliatesWidget locale={locale} />
        </div>
      </div>

      {/* Persistent Collapsible Right-Side Al Wasl Intelligence Panel */}
      <IntelligencePanel
        locale={locale}
        data={initialData}
        collapsed={aiCollapsed}
        onToggleCollapse={() => setAiCollapsed((c) => !c)}
        mobileOpen={aiMobileOpen}
        onCloseMobile={() => setAiMobileOpen(false)}
        canCreateBooking={permissions.canCreateBooking}
        canManageAcademies={permissions.canManageAcademies}
        canViewAudit={permissions.canViewAudit}
        isOwner={permissions.isOwner}
        onQuickCreateBooking={handleQuickCreateBooking}
        onFocusOccupancy={() => pitchSectionRef.current?.scrollIntoView({ behavior: "smooth" })}
      />

      {/* Mobile / Tablet floating trigger for Al Wasl Intelligence drawer */}
      <button
        type="button"
        onClick={() => setAiMobileOpen(true)}
        aria-label={t("ai.title")}
        className="fixed bottom-5 end-5 z-30 inline-flex h-11 items-center gap-2 rounded-full bg-brand px-4 text-xs font-bold text-brand-foreground shadow-lg hover:bg-brand-hover xl:hidden"
      >
        <SparklesIcon className="size-4" aria-hidden />
        <span>{t("ai.shortTitle")}</span>
      </button>
    </div>
  );
}
