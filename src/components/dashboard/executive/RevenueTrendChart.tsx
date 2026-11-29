"use client";

import { TrendingUpIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Panel } from "@/components/ui/primitives";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { DashboardRange, TrendPoint } from "@/modules/dashboard/server/executive";

export interface RevenueTrendChartProps {
  locale: "en" | "ar";
  range: DashboardRange;
  onRangeChange: (range: DashboardRange) => void;
  currency: string;
  points: TrendPoint[];
  totalMinor: number;
  growthPct: number | null;
}

function formatAxisDate(ymd: string, locale: "en" | "ar"): string {
  const dt = new Date(`${ymd}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return ymd;
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-AE-u-nu-latn" : "en-GB", {
    timeZone: "Asia/Dubai",
    day: "numeric",
    month: "short",
  }).format(dt);
}

function formatFullDate(ymd: string, locale: "en" | "ar"): string {
  const dt = new Date(`${ymd}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return ymd;
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-AE-u-nu-latn" : "en-GB", {
    timeZone: "Asia/Dubai",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(dt);
}

function formatAxisAed(minor: number, currency: string): string {
  const major = Math.round(minor / 100);
  if (major >= 10000) return `${currency} ${(major / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return `${currency} ${major.toLocaleString("en-US")}`;
}

/**
 * Booked Value Trend chart with zero-shift floating overlay tooltip.
 * - Hover/focus/touch tooltip is positioned absolutely above the plot area (never changes card or plot height).
 * - Uses human-readable dates ("29 Nov") and AED axis formatting ("AED 1,050") with tabular-nums.
 * - Flexes cleanly to align its bottom edge with the adjacent Live Booking Calendar.
 */
export function RevenueTrendChart({
  locale,
  range,
  onRangeChange,
  currency,
  points,
  totalMinor,
  growthPct,
}: RevenueTrendChartProps) {
  const t = useTranslations("executive");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const fmt = (minor: number) =>
    isCurrencyCode(currency) ? formatMoney(money(BigInt(minor), currency), locale) : `${minor} ${currency}`;

  const W = 540;
  const H = 168;
  const PAD_LEFT = 62;
  const PAD_RIGHT = 14;
  const PAD_TOP = 16;
  const PAD_BOTTOM = 26;
  const chartW = W - PAD_LEFT - PAD_RIGHT;
  const chartH = H - PAD_TOP - PAD_BOTTOM;

  const maxVal = Math.max(10000, ...points.map((p) => p.amountMinor));
  const coords = points.map((p, i) => {
    const x = PAD_LEFT + (points.length <= 1 ? chartW / 2 : (i / (points.length - 1)) * chartW);
    const y = PAD_TOP + chartH - (p.amountMinor / maxVal) * chartH;
    return { x, y, ...p };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPath =
    coords.length > 0
      ? `${linePath} L${coords[coords.length - 1]!.x.toFixed(1)},${(PAD_TOP + chartH).toFixed(1)} L${coords[0]!.x.toFixed(1)},${(PAD_TOP + chartH).toFixed(1)} Z`
      : "";

  const active = hoveredIdx != null ? coords[hoveredIdx] : null;
  const labelStep = Math.max(1, Math.floor(points.length / 5));

  // Clamp tooltip horizontal percentage inside [18%, 82%] so it never overflows card bounds
  const tooltipLeftPct = active ? Math.min(82, Math.max(18, (active.x / W) * 100)) : 50;

  return (
    <Panel
      aria-labelledby="trend-heading"
      data-tour="revenue-trend"
      className="flex min-w-0 flex-1 flex-col justify-between gap-3 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TrendingUpIcon className="size-4 shrink-0 text-brand" aria-hidden />
          <h2 id="trend-heading" className="text-[15px] font-semibold tracking-tight">
            {t("trend.title")}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <span className="whitespace-nowrap text-sm font-bold tabular-nums" dir="ltr">
            {fmt(totalMinor)}
          </span>
          {growthPct != null ? (
            <span
              className={cn(
                "whitespace-nowrap text-[11px] font-semibold tabular-nums",
                growthPct >= 0 ? "text-success" : "text-danger",
              )}
            >
              {growthPct >= 0 ? `+${growthPct}%` : `${growthPct}%`}
            </span>
          ) : null}
          <SegmentedControl
            ariaLabel={t("hero.rangeLabel")}
            value={range}
            onChange={onRangeChange}
            options={[
              { value: "7d", label: t("hero.ranges.7d") },
              { value: "30d", label: t("hero.ranges.30d") },
              { value: "90d", label: t("hero.ranges.90d") },
            ]}
          />
        </div>
      </div>

      {/* Fixed-height relative chart wrapper — floating tooltip never changes layout dimensions */}
      <div className="relative min-h-[168px] flex-1" onMouseLeave={() => setHoveredIdx(null)}>
        {active ? (
          <div
            role="tooltip"
            style={{ left: `${tooltipLeftPct}%` }}
            className="pointer-events-none absolute top-1 z-[var(--z-tooltip)] -translate-x-1/2 rounded-control border border-border bg-popover/95 px-3 py-2 text-xs shadow-lg backdrop-blur-xs"
          >
            <div className="whitespace-nowrap font-semibold text-foreground" dir="ltr">
              {formatFullDate(active.date, locale)}
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-3 whitespace-nowrap text-[11px] text-muted-foreground">
              <span>{t("kpis.bookedValue")}</span>
              <span className="font-semibold text-foreground tabular-nums" dir="ltr">
                {fmt(active.amountMinor)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 whitespace-nowrap text-[11px] text-muted-foreground">
              <span>{t("kpis.totalBookings")}</span>
              <span className="font-semibold text-foreground tabular-nums">{active.bookings}</span>
            </div>
          </div>
        ) : null}

        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="group" /* not "img": it contains focusable data points (axe nested-interactive) */
          aria-label={t("trend.ariaLabel")}
          className="h-full min-h-[168px] w-full overflow-visible"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="alwasl-trend-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFDD00" stopOpacity="0.3" />
              <stop offset="100%" stopColor="#FFDD00" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {[0, 0.5, 1].map((frac) => {
            const y = PAD_TOP + chartH * frac;
            const valMinor = (1 - frac) * maxVal;
            return (
              <g key={frac}>
                <line
                  x1={PAD_LEFT}
                  x2={W - PAD_RIGHT}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity="0.1"
                  strokeDasharray={frac === 1 ? undefined : "3 3"}
                />
                <text
                  x={PAD_LEFT - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-muted-foreground text-[10px] tabular-nums"
                >
                  {formatAxisAed(valMinor, currency)}
                </text>
              </g>
            );
          })}

          {areaPath ? <path d={areaPath} fill="url(#alwasl-trend-fill)" /> : null}
          {linePath ? (
            <path d={linePath} fill="none" stroke="#FFDD00" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
          ) : null}

          {/* Vertical hover guide line */}
          {active ? (
            <line
              x1={active.x}
              x2={active.x}
              y1={PAD_TOP}
              y2={PAD_TOP + chartH}
              stroke="#FFDD00"
              strokeOpacity="0.45"
              strokeDasharray="3 3"
            />
          ) : null}

          {coords.map((c, idx) => (
            <g
              key={c.date}
              tabIndex={0}
              role="button"
              aria-label={`${formatFullDate(c.date, locale)}: ${fmt(c.amountMinor)}, ${t("trend.bookingsCount", { count: c.bookings })}`}
              onMouseEnter={() => setHoveredIdx(idx)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx((cur) => (cur === idx ? null : cur))}
              onClick={() => setHoveredIdx(idx)}
              className="outline-none"
            >
              <rect
                x={c.x - Math.max(6, chartW / Math.max(1, coords.length) / 2)}
                y={PAD_TOP}
                width={Math.max(12, chartW / Math.max(1, coords.length))}
                height={chartH}
                fill="transparent"
              />
              {hoveredIdx === idx || c.amountMinor > 0 ? (
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={hoveredIdx === idx ? 4.5 : 2.5}
                  fill="#FFDD00"
                  stroke="#090909"
                  strokeWidth="1.5"
                />
              ) : null}
              {idx % labelStep === 0 || idx === coords.length - 1 ? (
                <text
                  x={c.x}
                  y={H - 6}
                  textAnchor="middle"
                  className="fill-muted-foreground text-[10px] tabular-nums"
                >
                  {formatAxisDate(c.date, locale)}
                </text>
              ) : null}
            </g>
          ))}
        </svg>
      </div>
    </Panel>
  );
}
