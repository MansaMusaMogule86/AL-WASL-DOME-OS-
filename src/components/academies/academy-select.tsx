"use client";

import { ChevronDownIcon, CheckIcon } from "lucide-react";
import { DropdownMenu as DM } from "radix-ui";
import { AcademyLogo } from "@/components/academies/academy-logo";
import { cn } from "@/lib/utils";
import type { AcademySummary } from "@/modules/academies/server/queries";

export interface AcademySelectProps {
  academies: readonly AcademySummary[];
  value: string | null;
  onChange: (academyId: string | null) => void;
  locale: "en" | "ar";
  placeholder: string;
  allLabel?: string;
  className?: string;
}

/**
 * Reusable academy selection dropdown with 32x32 AcademyLogo icons.
 * Ready for booking calendars, recurring reservations, contracts, and report filters.
 */
export function AcademySelect({
  academies,
  value,
  onChange,
  locale,
  placeholder,
  allLabel,
  className,
}: AcademySelectProps) {
  const selected = academies.find((a) => a.id === value) ?? null;
  const label = (a: AcademySummary) => (locale === "ar" && a.nameAr ? a.nameAr : a.nameEn);

  return (
    <DM.Root>
      <DM.Trigger
        type="button"
        className={cn(
          "flex h-10 w-full items-center justify-between gap-2 rounded-control border border-input bg-background px-3 text-sm hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring",
          className,
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selected ? (
            <>
              <AcademyLogo
                academyId={selected.id}
                slug={selected.slug}
                name={selected.nameEn}
                color={selected.color}
                logoMode={selected.logoMode}
                logoStoragePath={selected.logoStoragePath}
                size="dropdown"
              />
              <span className="truncate font-medium">{label(selected)}</span>
            </>
          ) : (
            <span className="truncate text-muted-foreground">{allLabel ?? placeholder}</span>
          )}
        </span>
        <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </DM.Trigger>
      <DM.Portal>
        <DM.Content
          align="start"
          sideOffset={6}
          className="z-[var(--z-popover)] max-h-72 w-72 overflow-y-auto rounded-panel border bg-popover p-1 shadow-lg"
        >
          {allLabel ? (
            <DM.Item
              onSelect={() => onChange(null)}
              className="flex h-10 cursor-default items-center gap-2.5 rounded-control px-2.5 text-sm outline-none data-[highlighted]:bg-muted"
            >
              <span className="flex-1 truncate">{allLabel}</span>
              {value === null ? <CheckIcon className="size-4 text-brand" aria-hidden /> : null}
            </DM.Item>
          ) : null}
          {academies.map((a) => (
            <DM.Item
              key={a.id}
              onSelect={() => onChange(a.id)}
              className="flex h-11 cursor-default items-center gap-2.5 rounded-control px-2.5 text-sm outline-none data-[highlighted]:bg-muted"
            >
              <AcademyLogo
                academyId={a.id}
                slug={a.slug}
                name={a.nameEn}
                color={a.color}
                logoMode={a.logoMode}
                logoStoragePath={a.logoStoragePath}
                size="dropdown"
              />
              <span className="flex-1 truncate">{label(a)}</span>
              {value === a.id ? <CheckIcon className="size-4 shrink-0 text-brand" aria-hidden /> : null}
            </DM.Item>
          ))}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}
