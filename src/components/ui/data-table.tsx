"use client";

import {
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  CheckIcon,
  MoreHorizontalIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { DropdownMenu as DM } from "radix-ui";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { StatusBadge, type StatusTone } from "@/components/ui/primitives";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";
import { cn } from "@/lib/utils";

export { StatusBadge, type StatusTone };

/** Single-line truncated text that preserves full value via tooltip. */
export function TruncatedText({
  text,
  className,
  dir,
}: {
  text: string;
  className?: string;
  dir?: "ltr" | "rtl" | "auto";
}) {
  return (
    <span title={text} dir={dir} className={cn("block min-w-0 truncate", className)}>
      {text}
    </span>
  );
}

/**
 * Formats ISO timestamps or YYYY-MM-DD dates as crisp single-line business dates (e.g. "29 Nov 2026")
 * in Asia/Dubai timezone. Never wraps across multiple lines.
 */
export function DateCell({
  value,
  locale = "en",
  includeTime = false,
  empty = "—",
  className,
}: {
  value: string | Date | null | undefined;
  locale?: "en" | "ar";
  includeTime?: boolean;
  empty?: string;
  className?: string;
}) {
  if (!value) {
    return <span className={cn("whitespace-nowrap text-muted-foreground", className)}>{empty}</span>;
  }
  const date =
    value instanceof Date
      ? value
      : /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? new Date(`${value}T12:00:00Z`)
        : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return <span className={cn("whitespace-nowrap text-muted-foreground", className)}>{empty}</span>;
  }
  const formatted = new Intl.DateTimeFormat(locale === "ar" ? "ar-AE-u-nu-latn" : "en-GB", {
    timeZone: "Asia/Dubai",
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(includeTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
  }).format(date);
  return (
    <time
      dateTime={date.toISOString()}
      dir="ltr"
      className={cn("inline-block whitespace-nowrap tabular-nums text-[13px] text-muted-foreground", className)}
    >
      {formatted}
    </time>
  );
}

/**
 * Single-line right-aligned AED currency cell.
 * Distinguishes confirmed zero balances from unavailable / pending finance modules.
 */
export function CurrencyCell({
  amountMinor,
  currency = "AED",
  locale = "en",
  unavailableReason,
  className,
}: {
  amountMinor?: bigint | number | string | null;
  currency?: string;
  locale?: "en" | "ar";
  unavailableReason?: string;
  className?: string;
}) {
  if (amountMinor == null) {
    return (
      <span
        title={unavailableReason}
        className={cn("inline-block whitespace-nowrap tabular-nums text-muted-foreground", className)}
      >
        —
        {unavailableReason ? <span className="sr-only"> {unavailableReason}</span> : null}
      </span>
    );
  }
  const minor = typeof amountMinor === "bigint" ? amountMinor : BigInt(String(amountMinor));
  const formatted = isCurrencyCode(currency)
    ? formatMoney(money(minor, currency), locale)
    : `${currency} ${minor.toString()}`;
  return (
    <span dir="ltr" className={cn("inline-block whitespace-nowrap font-mono text-[13px] font-medium tabular-nums", className)}>
      {formatted}
    </span>
  );
}

/** Primary entity cell (fixed logo/avatar + single-line title + secondary caption). */
export function EntityCell({
  media,
  title,
  subtitle,
  className,
}: {
  media: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 items-center gap-3", className)}>
      <div className="shrink-0">{media}</div>
      <div className="grid min-w-0 gap-0.5">
        <div className="min-w-0 truncate font-medium text-foreground">{title}</div>
        {subtitle ? <div className="min-w-0 truncate text-xs text-muted-foreground">{subtitle}</div> : null}
      </div>
    </div>
  );
}

export interface ColumnToggleOption {
  id: string;
  label: string;
  visible: boolean;
}

/** Dropdown menu for toggling optional secondary table columns and row density. */
export function ColumnVisibilityMenu({
  label,
  columns,
  onToggle,
  density,
  onDensityChange,
  densityLabels,
}: {
  label: string;
  columns: ColumnToggleOption[];
  onToggle: (id: string) => void;
  density?: "standard" | "compact";
  onDensityChange?: (d: "standard" | "compact") => void;
  densityLabels?: { heading: string; standard: string; compact: string };
}) {
  return (
    <DM.Root>
      <DM.Trigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5 whitespace-nowrap text-xs">
          <SlidersHorizontalIcon className="size-3.5" aria-hidden />
          {label}
        </Button>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content
          align="end"
          sideOffset={6}
          className="z-[var(--z-popover)] w-56 rounded-panel border bg-popover p-1.5 text-sm shadow-lg"
        >
          {columns.map((c) => (
            <DM.CheckboxItem
              key={c.id}
              checked={c.visible}
              onCheckedChange={() => onToggle(c.id)}
              className="flex h-8 cursor-default items-center gap-2 rounded-control px-2 text-xs outline-none data-[highlighted]:bg-muted"
            >
              <span className="inline-flex size-4 items-center justify-center rounded border border-input">
                {c.visible ? <CheckIcon className="size-3 text-brand" aria-hidden /> : null}
              </span>
              <span className="truncate">{c.label}</span>
            </DM.CheckboxItem>
          ))}
          {density && onDensityChange && densityLabels ? (
            <>
              <DM.Separator className="my-1.5 h-px bg-border" />
              <div className="px-2 py-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                {densityLabels.heading}
              </div>
              {(["standard", "compact"] as const).map((d) => (
                <DM.Item
                  key={d}
                  onSelect={() => onDensityChange(d)}
                  className="flex h-8 cursor-default items-center justify-between rounded-control px-2 text-xs outline-none data-[highlighted]:bg-muted"
                >
                  <span>{densityLabels[d]}</span>
                  {density === d ? <CheckIcon className="size-3.5 text-brand" aria-hidden /> : null}
                </DM.Item>
              ))}
            </>
          ) : null}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

export interface RowActionItem {
  key: string;
  label: string;
  href?: string;
  external?: boolean;
  onSelect?: () => void;
  danger?: boolean;
}

/** Accessible three-dot row action menu. */
export function DataTableRowActions({
  ariaLabel,
  items,
}: {
  ariaLabel: string;
  items: RowActionItem[];
}) {
  if (items.length === 0) return null;
  return (
    <DM.Root>
      <DM.Trigger
        type="button"
        aria-label={ariaLabel}
        className="inline-flex size-8 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        <MoreHorizontalIcon className="size-4" aria-hidden />
      </DM.Trigger>
      <DM.Portal>
        <DM.Content
          align="end"
          sideOffset={4}
          className="z-[var(--z-popover)] min-w-44 rounded-panel border bg-popover p-1 text-xs shadow-lg"
        >
          {items.map((item) => {
            const cls = cn(
              "flex h-8 w-full cursor-default items-center rounded-control px-2.5 text-start outline-none data-[highlighted]:bg-muted",
              item.danger && "text-danger",
            );
            if (item.href) {
              return (
                <DM.Item key={item.key} asChild className={cls}>
                  <a
                    href={item.href}
                    target={item.external ? "_blank" : undefined}
                    rel={item.external ? "noopener noreferrer" : undefined}
                  >
                    {item.label}
                  </a>
                </DM.Item>
              );
            }
            return (
              <DM.Item key={item.key} onSelect={item.onSelect} className={cls}>
                {item.label}
              </DM.Item>
            );
          })}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

/** Sortable column header button with clear ascending/descending indicator. */
export function DataTableColumnHeader({
  label,
  active = false,
  direction = "asc",
  onClick,
  align = "start",
}: {
  label: string;
  active?: boolean;
  direction?: "asc" | "desc";
  onClick?: () => void;
  align?: "start" | "end";
}) {
  if (!onClick) {
    return <span className={cn("whitespace-nowrap", align === "end" && "block text-end")}>{label}</span>;
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap font-medium uppercase tracking-wider hover:text-foreground",
        active && "text-foreground",
        align === "end" && "ms-auto flex-row-reverse",
      )}
    >
      <span>{label}</span>
      {active ? (
        direction === "asc" ? (
          <ArrowUpIcon className="size-3" aria-hidden />
        ) : (
          <ArrowDownIcon className="size-3" aria-hidden />
        )
      ) : (
        <ArrowUpDownIcon className="size-3 opacity-50" aria-hidden />
      )}
    </button>
  );
}

export function DataTableToolbar({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-2.5", className)}>
      {children}
    </div>
  );
}
