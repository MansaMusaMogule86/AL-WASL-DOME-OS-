"use client";

import { PrinterIcon } from "lucide-react";

export function PrintButton({ label }: { label: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="inline-flex h-9 items-center gap-2 rounded-control border border-input bg-background px-3 text-sm font-medium hover:bg-muted">
      <PrinterIcon className="size-4" aria-hidden />{label}
    </button>
  );
}
