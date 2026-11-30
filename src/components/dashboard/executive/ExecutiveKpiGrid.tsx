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
        "group relative flex h-full min-h-[104px] flex-col justify-between gap-2 overflow-hidden rounded-panel border bg-surface-raised px-3 py-3 transition-colors",
        href && "hover:border-brand/60",
      )}
    >
      <span
        aria-hidden
        className={cn("absolute inset-x-0 top-0 h-0.5", accent ? "bg-brand" : "bg-transparent group-hover:bg-brand/60")}
      />
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-control border bg-surface text-foreground">
            {icon}
          </span>
          <span className="truncate whitespace-nowrap text-[11px] font-medium text-muted-foreground 2xl:text-xs">{label}</span>
        </div>
        <span
          title={tooltip}
          aria-label={tooltip}
          className="inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground/60 hover:text-foreground"
        >
          <InfoIcon className="size-3.5" aria-hidden />
        </span>
      </div>

      <div className="flex min-w-0 items-baseline justify-between gap-1.5">
        <p className="min-w-0 whitespace-nowrap text-[20px] font-bold leading-none tracking-tight tabular-nums xl:text-[16px] 2xl:text-[19px]">
          {value}
        </p>
        {growthPct != null ? (
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
              growthPct >= 0 ? "bg-success/15 text-success" : "bg-danger/15 text-danger",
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
          <span className="shrink-0 whitespace-nowrap rounded border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            {unavailableBadge}
          </span>
        ) : null}
      </div>

      {progressPct != null ? (
        <div className="grid gap-1">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className="h-full rounded-full bg-brand transition-[width]"
              style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
            />
          </div>
          <p className="whitespace-nowrap text-[11px] text-muted-foreground tabular-nums">{sublabel}</p>
        </div>
      ) : (
        <p className="truncate whitespace-nowrap text-[11px] text-muted-foreground">{sublabel}</p>
      )}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block h-full min-w-0 focus-visible:rounded-panel">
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
 * Six principal executive KPI cards: 6 cols on wide desktop (xl+), 3 cols tablet/laptop, 2 cols mobile.
 * Short crisp sublabels; detailed metric definitions live in info tooltips.
 */
export function ExecutiveKpiGrid({ locale, data }: ExecutiveKpiGridProps) {
  const t = useTranslations("executive");
  const num = (n: number) => new Intl.NumberFormat(locale === "ar" ? "ar-AE" : "en-AE").format(n);
  const k = data.kpis;
  const formattedBookedValue = isCurrencyCode(k.bookedValue.currency)
    ? formatMoney(money(BigInt(k.bookedValue.amountMinor), k.bookedValue.currency), locale)
    : `${k.bookedValue.amountMinor} ${k.bookedValue.currency}`;

  return (
    <div
      role="group"
      aria-label={t("kpis.ariaLabel")}
      data-tour="kpi-grid"
      className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6"
    >
      <div data-tour="kpi-booked-value" className="min-w-0">
        <ExecutiveKpiCard
          icon={<BanknoteIcon className="size-3.5 text-brand" aria-hidden />}
          label={t("kpis.bookedValue")}
          value={<span dir="ltr">{formattedBookedValue}</span>}
          sublabel={t(`hero.ranges.${data.range}`)}
          growthPct={k.bookedValue.growthPct}
          tooltip={t("kpis.bookedValueTooltip")}
          href={`/${locale}/app/facilities`}
          accent
        />
      </div>

      <ExecutiveKpiCard
        icon={<CalendarCheck2Icon className="size-3.5 text-info" aria-hidden />}
        label={t("kpis.totalBookings")}
        value={num(k.totalBookings.count)}
        sublabel={k.openHolds > 0 ? t("kpis.bookingsWithHolds", { holds: num(k.openHolds) }) : t(`hero.ranges.${data.range}`)}
        growthPct={k.totalBookings.growthPct}
        tooltip={t("kpis.totalBookingsTooltip")}
        href={`/${locale}/app/facilities`}
      />

      <ExecutiveKpiCard
        icon={<UsersIcon className="size-3.5 text-success" aria-hidden />}
        label={t("kpis.activeCustomers")}
        value={num(k.activeCustomers.count)}
        sublabel={t(`hero.ranges.${data.range}`)}
        growthPct={k.activeCustomers.growthPct}
        tooltip={t("kpis.activeCustomersTooltip")}
        href={`/${locale}/app/academies/directory`}
      />

      <div data-tour="kpi-occupancy" className="min-w-0">
        <ExecutiveKpiCard
          icon={<ActivityIcon className="size-3.5 text-brand" aria-hidden />}
          label={t("kpis.pitchOccupancy")}
          value={k.pitchOccupancy ? `${num(k.pitchOccupancy.percent)}%` : "—"}
          sublabel={
            k.pitchOccupancy
              ? `${(k.pitchOccupancy.bookedUnitMinutes / 60).toFixed(1)}h / ${(k.pitchOccupancy.scheduledUnitMinutes / 60).toFixed(1)}h`
              : "—"
          }
          progressPct={k.pitchOccupancy?.percent ?? null}
          tooltip={t("kpis.pitchOccupancyTooltip")}
          href={`/${locale}/app/facilities`}
        />
      </div>

      <ExecutiveKpiCard
        icon={<HandshakeIcon className="size-3.5 text-muted-foreground" aria-hidden />}
        label={t("kpis.affiliateRevenue")}
        value={<span className="text-muted-foreground">—</span>}
        sublabel={t("readiness.pending")}
        unavailableBadge={t("readiness.pending")}
        tooltip={t("kpis.affiliateTooltip")}
        href={`/${locale}/app/readiness`}
      />

      <ExecutiveKpiCard
        icon={<TrophyIcon className="size-3.5 text-warning" aria-hidden />}
        label={t("kpis.gamesEvents")}
        value={num(k.gamesAndEvents.count)}
        sublabel={t(`kpis.gamesEventsNext.${data.range}`)}
        tooltip={t("kpis.gamesEventsTooltip")}
        href={`/${locale}/app/facilities`}
      />
    </div>
  );
}
