import type { ReactNode } from "react";

/** Secondary / destructive actions that need a reason: hidden behind a small toggle so rows stay aligned. */
export function MoreActions({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group text-sm">
      <summary className="inline-flex h-8 cursor-pointer list-none items-center rounded-control border border-input bg-background px-3 text-xs font-medium hover:bg-muted [&::-webkit-details-marker]:hidden">
        {label}
      </summary>
      <div className="mt-2 flex flex-wrap items-end gap-3 rounded-panel border bg-surface p-3">{children}</div>
    </details>
  );
}
