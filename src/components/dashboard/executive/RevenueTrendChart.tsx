"use client";

import { ArrowUpRightIcon, TrendingUpIcon } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Panel } from "@/components/ui/primitives";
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

/**
 * Interactive yellow line + subtle area chart showing Booked Value Trend (agreed booking prices).
 * Truthfully labelled "Booked Value Trend" until Phase 04 collected cash is live.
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

  const W = 720;
  const H = 200;
  const PAD_X = 16;
  const PAD_TOP = 16;
  const PAD_BOTTOM = 28;
  const chartW = W - PAD_X * 2;
  const chartH = H - PAD_TOP - PAD_BOTTOM;

  const maxVal = Math.max(100, ...points.map((p) => p.amountMinor));
  const coords = points.map((p, i) => {
    const x = PAD_X + (points.length <= 1 ? chartW / 2 : (i / (points.length - 1)) * chartW);
    const y = PAD_TOP + chartH - (p.amountMinor / maxVal) * chartH;
    return { x, y, ...p };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPath =
    coords.length > 0
      ? `${linePath} L${coords[coords.length - 1]!.x.toFixed(1)},${(PAD_TOP + chartH).toFixed(1)} L${coords[0]!.x.toFixed(1)},${(PAD_TOP + chartH).toFixed(1)} Z`
      : "";

  const active = hoveredIdx != null ? coords[hoveredIdx] : null;
  const labelStep = Math.max(1, Math.floor(points.length / 6));

  return (
    <Panel aria-labelledby="trend-heading" className="grid gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-0.5">
          <div className="flex items-center gap-2">
            <TrendingUpIcon className="size-4 text-brand" aria-hidden />
            <h2 id="trend-heading" className="text-base font-semibold tracking-tight">
              {t("trend.title")}
            </h2>
          </div>
          <p className="text-xs text-muted-foreground">{t("trend.subtitle")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="text-end">
            <div className="font-mono text-lg font-bold tabular" dir="ltr">
              {fmt(totalMinor)}
            </div>
            {growthPct != null ? (
              <span
                className={cn(
                  "text-[11px] font-semibold tabular",
                  growthPct >= 0 ? "text-success" : "text-danger",
                )}
              >
                {growthPct >= 0 ? `+${growthPct}%` : `${growthPct}%`} {t("trend.vsPrev")}
              </span>
            ) : null}
          </div>

          <div role="group" aria-label={t("hero.rangeLabel")} className="inline-flex rounded-control border bg-surface p-0.5">
            {(["7d", "30d", "90d"] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onRangeChange(r)}
                aria-pressed={range === r}
                className={cn(
                  "h-7 rounded-[4px] px-2 text-xs font-medium",
                  range === r ? "bg-brand text-brand-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(`hero.ranges.${r}`)}
              </button>
            ))}
          </div>

          <Link
            href={`/${locale}/app/facilities`}
            className="inline-flex h-8 items-center gap-1 rounded-control border px-2.5 text-xs font-medium hover:bg-muted"
          >
            {t("trend.report")}
            <ArrowUpRightIcon className="size-3.5" aria-hidden />
          </Link>
        </div>
      </div>

      {/* Interactive yellow line + area SVG chart */}
      <div className="relative w-full">
        {active ? (
          <div className="mb-1 flex items-center justify-between rounded-control border bg-surface px-3 py-1 text-xs">
            <span className="font-mono text-muted-foreground" dir="ltr">{active.date}</span>
            <span className="font-mono font-semibold tabular" dir="ltr">
              {fmt(active.amountMinor)} · {t("trend.bookingsCount", { count: active.bookings })}
            </span>
          </div>
        ) : null}

        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={t("trend.ariaLabel")}
          className="h-48 w-full overflow-visible"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <defs>
            <linearGradient id="alwasl-trend-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFDD00" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#FFDD00" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal reference gridlines */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const y = PAD_TOP + chartH * frac;
            return (
              <line
                key={frac}
                x1={PAD_X}
                x2={W - PAD_X}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeOpacity="0.1"
                strokeDasharray={frac === 1 ? undefined : "3 3"}
              />
            );
          })}

          {areaPath ? <path d={areaPath} fill="url(#alwasl-trend-fill)" /> : null}
          {linePath ? (
            <path d={linePath} fill="none" stroke="#FFDD00" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          ) : null}

          {/* Data points & interactive hover columns */}
          {coords.map((c, idx) => (
            <g key={c.date} onMouseEnter={() => setHoveredIdx(idx)}>
              <rect
                x={c.x - Math.max(8, chartW / Math.max(1, coords.length) / 2)}
                y={PAD_TOP}
                width={Math.max(16, chartW / Math.max(1, coords.length))}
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
                  className="fill-muted-foreground font-mono text-[10px]"
                >
                  {c.date.slice(5)}
                </text>
              ) : null}
            </g>
          ))}
        </svg>
      </div>
    </Panel>
  );
}
