/** Small presentational primitives (shadcn-style, hand-authored — D-024). */
import { Label as LabelPrimitive } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "flex h-9 w-full rounded-control border border-input bg-background px-3 text-base sm:text-sm placeholder:text-muted-foreground aria-[invalid=true]:border-danger disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "flex h-9 w-full rounded-control border border-input bg-background px-2 text-base sm:text-sm disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }: ComponentProps<typeof LabelPrimitive.Root>) {
  return <LabelPrimitive.Root className={cn("text-sm font-medium", className)} {...props} />;
}

export function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && !error ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? (
        <p id={`${htmlFor}-error`} role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Panel({ className, ...props }: ComponentProps<"section">) {
  return <section className={cn("rounded-panel border bg-surface-raised shadow-card", className)} {...props} />;
}

export type StatusTone = "neutral" | "success" | "warning" | "danger" | "info" | "brand";

export function Badge({
  className,
  tone = "neutral",
  dot = false,
  children,
  ...props
}: ComponentProps<"span"> & { tone?: StatusTone; dot?: boolean }) {
  // Compact single-line enterprise status pill (22px height, 8px horizontal padding, 11px medium).
  const tones: Record<StatusTone, string> = {
    neutral: "border-border/70 bg-muted text-muted-foreground",
    success: "border-success/25 bg-success/12 text-success",
    warning: "border-warning/25 bg-warning/12 text-warning",
    danger: "border-danger/25 bg-danger/12 text-danger",
    info: "border-info/25 bg-info/12 text-info",
    brand: "border-brand/40 bg-brand text-brand-foreground",
  };
  const dotColors: Record<StatusTone, string> = {
    neutral: "bg-muted-foreground",
    success: "bg-success",
    warning: "bg-warning",
    danger: "bg-danger",
    info: "bg-info",
    brand: "bg-brand-foreground",
  };
  return (
    <span
      className={cn(
        "inline-flex h-[22px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control border px-2 text-[11px] font-medium leading-none",
        tones[tone],
        className,
      )}
      {...props}
    >
      {dot ? <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", dotColors[tone])} /> : null}
      {children}
    </span>
  );
}

export const StatusBadge = Badge;

export function PageHeader({
  title,
  subtitle,
  actions,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-wrap items-end justify-between gap-3", className)}>
      <div className="grid min-w-0 gap-1">
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight">{title}</h1>
        {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return <div aria-hidden className={cn("animate-pulse rounded-control bg-muted", className)} {...props} />;
}

export function Alert({
  tone = "info",
  className,
  ...props
}: ComponentProps<"div"> & { tone?: "info" | "danger" | "warning" | "success" }) {
  const tones = {
    info: "border-info/30 text-foreground",
    danger: "border-danger/40 text-danger",
    warning: "border-warning/40 text-foreground",
    success: "border-success/40 text-foreground",
  } as const;
  return <div role="status" className={cn("rounded-panel border bg-surface p-3 text-sm", tones[tone], className)} {...props} />;
}

export function Table({ className, ...props }: ComponentProps<"table">) {
  return (
    // `relative`: sr-only (absolutely positioned) text in off-screen columns must stay inside the scroll box,
    // otherwise it widens the whole page.
    <div className="relative w-full overflow-x-auto">
      <table className={cn("w-full caption-bottom text-[13.5px] leading-snug", className)} {...props} />
    </div>
  );
}
export const THead = ({ className, ...p }: ComponentProps<"thead">) => (
  <thead className={cn("sticky top-0 z-10 border-b bg-surface text-muted-foreground", className)} {...p} />
);
export const TBody = ({ className, ...p }: ComponentProps<"tbody">) => (
  <tbody className={cn("divide-y divide-border/70", className)} {...p} />
);
export const TR = ({ className, ...p }: ComponentProps<"tr">) => (
  <tr className={cn("transition-colors hover:bg-muted/35", className)} {...p} />
);
export const TH = ({ className, ...p }: ComponentProps<"th">) => (
  <th
    className={cn(
      "h-10 whitespace-nowrap px-3.5 text-start text-[12px] font-medium uppercase tracking-wider text-muted-foreground",
      className,
    )}
    {...p}
  />
);
export const TD = ({ className, ...p }: ComponentProps<"td">) => (
  <td className={cn("px-3.5 py-2.5 align-middle", className)} {...p} />
);
