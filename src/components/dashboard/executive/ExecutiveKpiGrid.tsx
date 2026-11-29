"use client";

import {
  ActivityIcon,
  ArrowDownRightIcon,
  ArrowUpRightIcon,
  BanknoteIcon,
  CalendarCheck2Icon,
  HandshakeIcon,
  InfoIcon,
  TrophyIcon,
  UsersIcon,
} from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { ExecutiveDashboardData } from "@/modules/dashboard/server/executive";

export interface ExecutiveKpiCardProps {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  sublabel: string;
  growthPct?: number | null;
  tooltip: string;
  href?: string;
  progressPct?: number | null;
  unavailableBadge?: string;
  accent?: boolean;
}

export function ExecutiveKpiCard({
  icon,
  label,
  value,
  sublabel,
  growthPct,
  tooltip,
  href,
  progressPct,
  unavailableBadge,
  accent = false,
}: ExecutiveKpiCardProps) {
  const inner = (
    <div
      className={cn(
        "group relative flex h-full flex-col justify-between gap-2 overflow-hidden rounded-panel border bg-surface-raised p-3.5 transition-colors",
        href && "hover:border-brand/60",
      )}
    >
      <span
        aria-hidden
        className={cn("absolute inset-x-0 top-0 h-0.5", accent ? "bg-brand" : "bg-transparent group-hover:bg-brand/60")}
      />
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-control border bg-surface text-foreground">
            {icon}
          </span>
          <dt className="truncate text-xs font-medium text-muted-foreground">{label}</dt>
        </div>
        <span
          title={tooltip}
          aria-label={tooltip}
          className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground/70 hover:text-foreground"
        >
          <InfoIcon className="size-3.5" aria-hidden />
        </span>
      </div>

      <div className="flex items-baseline justify-between gap-2">
        <dd className="truncate text-xl font-bold tracking-tight tabular sm:text-2xl">{value}</dd>
        {growthPct != null ? (
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular",
              growthPct >= 0
                ? "bg-success/15 text-success"
                : "bg-danger/15 text-danger",
            )}
          >
            {growthPct >= 0 ? (
              <ArrowUpRightIcon className="size-3" aria-hidden />
            ) : (
              <ArrowDownRightIcon className="size-3" aria-hidden />
            )}
            {growthPct >= 0 ? `+${growthPct}%` : `${growthPct}%`}
          </span>
        ) : unavailableBadge ? (
          <span className="shrink-0 rounded border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            {unavailableBadge}
          </span>
        ) : null}
      </div>

      {progressPct != null ? (
        <div className="grid gap-1">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className="h-full rounded-full bg-brand transition-all"
              style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
            />
          </div>
          <p className="truncate text-[11px] text-muted-foreground">{sublabel}</p>
        </div>
      ) : (
        <p className="truncate text-[11px] text-muted-foreground">{sublabel}</p>
      )}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block h-full focus-visible:rounded-panel">
        {inner}
      </Link>
    );
  }
  return inner;
}

export interface ExecutiveKpiGridProps {
  locale: "en" | "ar";
  data: ExecutiveDashboardData;
}

/**
 * Six principal executive KPI cards in one desktop row (2 cols mobile, 3 cols tablet, 6 cols desktop).
 * Uses real database metrics only; unavailable modules display honest compact readiness states.
 */
export function ExecutiveKpiGrid({ locale, data }: ExecutiveKpiGridProps) {
  const t = useTranslations("executive");
  const num = (n: number) => new Intl.NumberFormat(locale === "ar" ? "ar-AE" : "en-AE").format(n);
  const k = data.kpis;
  const formattedBookedValue = isCurrencyCode(k.bookedValue.currency)
    ? formatMoney(money(BigInt(k.bookedValue.amountMinor), k.bookedValue.currency), locale)
    : `${k.bookedValue.amountMinor} ${k.bookedValue.currency}`;

  return (
    <dl
      aria-label={t("kpis.ariaLabel")}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6"
    >
      {/* Card 1: Booked Value (labelled accurately until Phase 04 collected cash exists) */}
      <ExecutiveKpiCard
        icon={<BanknoteIcon className="size-4 text-brand" aria-hidden />}
        label={t("kpis.bookedValue")}
        value={<span dir="ltr">{formattedBookedValue}</span>}
        sublabel={t("kpis.bookedValueHint")}
        growthPct={k.bookedValue.growthPct}
        tooltip={t("kpis.bookedValueTooltip")}
        href={`/${locale}/app/facilities`}
        accent
      />

      {/* Card 2: Total Bookings */}
      <ExecutiveKpiCard
        icon={<CalendarCheck2Icon className="size-4 text-info" aria-hidden />}
        label={t("kpis.totalBookings")}
        value={num(k.totalBookings.count)}
        sublabel={
          k.openHolds > 0
            ? t("kpis.bookingsWithHolds", { holds: num(k.openHolds) })
            : t("kpis.totalBookingsHint")
        }
        growthPct={k.totalBookings.growthPct}
        tooltip={t("kpis.totalBookingsTooltip")}
        href={`/${locale}/app/facilities`}
      />

      {/* Card 3: Active Customers */}
      <ExecutiveKpiCard
        icon={<UsersIcon className="size-4 text-success" aria-hidden />}
        label={t("kpis.activeCustomers")}
        value={num(k.activeCustomers.count)}
        sublabel={t("kpis.activeCustomersHint")}
        growthPct={k.activeCustomers.growthPct}
        tooltip={t("kpis.activeCustomersTooltip")}
        href={`/${locale}/app/academies/directory`}
      />

      {/* Card 4: Pitch Occupancy (physical-unit deduplicated) */}
      <ExecutiveKpiCard
        icon={<ActivityIcon className="size-4 text-brand" aria-hidden />}
        label={t("kpis.pitchOccupancy")}
        value={k.pitchOccupancy ? `${num(k.pitchOccupancy.percent)}%` : "—"}
        sublabel={
          k.pitchOccupancy
            ? t("kpis.occupancyHours", {
                booked: (k.pitchOccupancy.bookedUnitMinutes / 60).toFixed(1),
                total: (k.pitchOccupancy.scheduledUnitMinutes / 60).toFixed(1),
              })
            : t("kpis.occupancyNone")
        }
        progressPct={k.pitchOccupancy?.percent ?? null}
        tooltip={t("kpis.pitchOccupancyTooltip")}
        href={`/${locale}/app/facilities`}
      />

      {/* Card 5: Affiliate Revenue (honest readiness state until Phase 08) */}
      <ExecutiveKpiCard
        icon={<HandshakeIcon className="size-4 text-muted-foreground" aria-hidden />}
        label={t("kpis.affiliateRevenue")}
        value={<span className="text-muted-foreground">—</span>}
        sublabel={t("kpis.affiliatePending")}
        unavailableBadge={t("readiness.pending")}
        tooltip={t("kpis.affiliateTooltip")}
        href={`/${locale}/app/readiness`}
      />

      {/* Card 6: Games & Events */}
      <ExecutiveKpiCard
        icon={<TrophyIcon className="size-4 text-warning" aria-hidden />}
        label={t("kpis.gamesEvents")}
        value={num(k.gamesAndEvents.count)}
        sublabel={t("kpis.gamesEventsHint")}
        tooltip={t("kpis.gamesEventsTooltip")}
        href={`/${locale}/app/facilities`}
      />
    </dl>
  );
}
