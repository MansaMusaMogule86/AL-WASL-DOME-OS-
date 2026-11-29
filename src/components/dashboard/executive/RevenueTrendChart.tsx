"use client";

import { TrendingUpIcon } from "lucide-react";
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
 * Compact yellow line + area chart positioned beneath LivePitchStatus in the right operational column.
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

  const W = 520;
  const H = 152;
  const PAD_LEFT = 46;
  const PAD_RIGHT = 12;
  const PAD_TOP = 12;
  const PAD_BOTTOM = 24;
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

  return (
    <Panel aria-labelledby="trend-heading" className="grid min-w-0 gap-2.5 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TrendingUpIcon className="size-4 shrink-0 text-brand" aria-hidden />
          <h2 id="trend-heading" className="text-[15px] font-semibold tracking-tight">
            {t("trend.title")}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-sm font-bold tabular-nums" dir="ltr">
            {fmt(totalMinor)}
          </span>
          {growthPct != null ? (
            <span className={cn("text-[11px] font-semibold tabular-nums", growthPct >= 0 ? "text-success" : "text-danger")}>
              {growthPct >= 0 ? `+${growthPct}%` : `${growthPct}%`}
            </span>
          ) : null}
          <div role="group" aria-label={t("hero.rangeLabel")} className="inline-flex rounded-control border bg-surface p-0.5">
            {(["7d", "30d", "90d"] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onRangeChange(r)}
                aria-pressed={range === r}
                className={cn(
                  "h-6 rounded-[4px] px-1.5 text-[11px] font-medium",
                  range === r ? "bg-brand text-brand-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(`hero.ranges.${r}`)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {active ? (
        <div className="flex items-center justify-between rounded-control border bg-surface px-2.5 py-1 text-[11px]">
          <span className="font-mono text-muted-foreground" dir="ltr">{active.date}</span>
          <span className="font-mono font-semibold tabular-nums" dir="ltr">
            {fmt(active.amountMinor)} · {t("trend.bookingsCount", { count: active.bookings })}
          </span>
        </div>
      ) : null}

      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={t("trend.ariaLabel")}
        className="h-36 w-full overflow-visible"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <defs>
          <linearGradient id="alwasl-trend-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFDD00" stopOpacity="0.3" />
            <stop offset="100%" stopColor="#FFDD00" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {[0, 0.5, 1].map((frac) => {
          const y = PAD_TOP + chartH * frac;
          const valAed = Math.round(((1 - frac) * maxVal) / 100);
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
                x={PAD_LEFT - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-muted-foreground font-mono text-[9px]"
              >
                {valAed}
              </text>
            </g>
          );
        })}

        {areaPath ? <path d={areaPath} fill="url(#alwasl-trend-fill)" /> : null}
        {linePath ? (
          <path d={linePath} fill="none" stroke="#FFDD00" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
        ) : null}

        {coords.map((c, idx) => (
          <g key={c.date} onMouseEnter={() => setHoveredIdx(idx)}>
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
                r={hoveredIdx === idx ? 4 : 2.2}
                fill="#FFDD00"
                stroke="#090909"
                strokeWidth="1.2"
              />
            ) : null}
            {idx % labelStep === 0 || idx === coords.length - 1 ? (
              <text
                x={c.x}
                y={H - 5}
                textAnchor="middle"
                className="fill-muted-foreground font-mono text-[9px]"
              >
                {c.date.slice(5)}
              </text>
            ) : null}
          </g>
        ))}
      </svg>
    </Panel>
  );
}
