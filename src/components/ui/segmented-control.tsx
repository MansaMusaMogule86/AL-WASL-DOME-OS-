"use client";

import { cn } from "@/lib/utils";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: "sm" | "md";
  tone?: "surface" | "hero";
  className?: string;
}

/**
 * Shared segmented control (7D/30D/90D, Day/Week, etc.).
 * Identical dimensions in every state, Al Wasl yellow active fill with black text,
 * focus-visible keyboard ring only, zero layout shift on selection.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = "sm",
  tone = "surface",
  className,
}: SegmentedControlProps<T>) {
  const isHero = tone === "hero";
  const btnHeight = size === "md" ? "h-7 px-2.5 text-xs" : "h-6 px-2 text-[11px]";

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex shrink-0 items-center rounded-control border p-0.5",
        isHero
          ? "border-white/20 bg-black/55 backdrop-blur-xs"
          : "border-border bg-surface",
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            aria-pressed={active}
            className={cn(
              "inline-flex items-center justify-center whitespace-nowrap rounded-[4px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              btnHeight,
              active
                ? "bg-brand text-brand-foreground"
                : isHero
                  ? "text-white/85 hover:bg-white/10 hover:text-white"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
