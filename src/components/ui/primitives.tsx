/** Small presentational primitives (shadcn-style, hand-authored — D-024). */
import { Label as LabelPrimitive } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "flex h-9 w-full rounded-control border border-input bg-background px-3 text-sm placeholder:text-muted-foreground aria-[invalid=true]:border-danger disabled:opacity-50",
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
        "flex h-9 w-full rounded-control border border-input bg-background px-2 text-sm disabled:opacity-50",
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

export function Badge({
  className,
  tone = "neutral",
  ...props
}: ComponentProps<"span"> & { tone?: "neutral" | "success" | "warning" | "danger" | "info" | "brand" }) {
  // Tinted background + full-strength text; every status also carries a text label (never colour alone).
  const tones = {
    neutral: "bg-muted text-muted-foreground",
    success: "bg-success/12 text-success",
    warning: "bg-warning/12 text-warning",
    danger: "bg-danger/12 text-danger",
    info: "bg-info/12 text-info",
    brand: "bg-brand text-brand-foreground",
  } as const;
  return (
    <span
      className={cn("inline-flex items-center rounded-control px-2 py-0.5 text-xs font-medium", tones[tone], className)}
      {...props}
    />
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
    <div className="w-full overflow-x-auto">
      <table className={cn("w-full caption-bottom text-sm", className)} {...props} />
    </div>
  );
}
export const THead = (p: ComponentProps<"thead">) => <thead className="bg-surface text-muted-foreground" {...p} />;
export const TBody = (p: ComponentProps<"tbody">) => <tbody className="divide-y" {...p} />;
export const TR = ({ className, ...p }: ComponentProps<"tr">) => <tr className={cn("border-b", className)} {...p} />;
export const TH = ({ className, ...p }: ComponentProps<"th">) => (
  <th className={cn("h-9 px-3 text-start text-xs font-medium uppercase tracking-wide", className)} {...p} />
);
export const TD = ({ className, ...p }: ComponentProps<"td">) => (
  <td className={cn("px-3 py-2.5 align-middle", className)} {...p} />
);
