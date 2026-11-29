"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";
import {
  ACADEMY_LOGO_SIZES,
  academyInitials,
  resolveAcademyLogo,
  type AcademyLogoMode,
  type AcademyLogoSize,
} from "@/modules/academies/logos";

/**
 * Assets are pre-normalized (512×512, logo ≈ 92% of the canvas — see docs/branding/README.md),
 * so the frame adds only 2–3 px: more padding would shrink logos that already carry their own margin.
 */
const FRAME_BY_SIZE: Record<AcademyLogoSize, string> = {
  calendar: "p-px rounded-[4px]",
  dropdown: "p-[2px] rounded-[6px]",
  widget: "p-[2px] rounded-[8px]",
  table: "p-[2px] rounded-[8px]",
  card: "p-[3px] rounded-[8px]",
  profile: "p-[3px] rounded-[8px]",
};

const INITIALS_TEXT_BY_SIZE: Record<AcademyLogoSize, string> = {
  calendar: "text-[10px]",
  dropdown: "text-xs",
  widget: "text-xs",
  table: "text-sm",
  card: "text-2xl",
  profile: "text-3xl",
};

export interface AcademyLogoProps {
  /** Academy display name (used for accessible alt text and initials fallback). */
  name: string;
  /** Stable academy UUID (required for custom uploaded logos). */
  academyId?: string;
  /** Stable academy slug (used for centralized default logo mapping). */
  slug?: string | null;
  /** Logo display mode from the database ('default' | 'custom' | 'none'). */
  logoMode?: AcademyLogoMode | string | null;
  /** Storage path for a custom uploaded logo. */
  logoStoragePath?: string | null;
  /** Optional preview URL override (e.g. local blob: URL before upload). */
  previewSrc?: string | null;
  /** Calendar/brand color for the initials fallback when no logo is available. */
  color?: string | null;
  /** Standardized CRM size preset (calendar=24, dropdown=32, widget=40, table=48, card=96, profile=112). */
  size?: AcademyLogoSize;
  /** Optional localized alt text; defaults to "<name> logo". */
  alt?: string;
  /** Mark as priority for above-the-fold profile headers. */
  priority?: boolean;
  className?: string;
}

/**
 * Reusable academy logo component built on Next.js Image.
 * - Preserves original aspect ratio via `object-contain` (never crops, stretches, or distorts).
 * - Uses fixed dimensions matching the CRM size preset to prevent layout shift.
 * - Neutral white contrasting container keeps dark/transparent PNG, WebP, and SVG logos legible in light and dark themes.
 * - Automatically falls back to a clean initials placeholder if the asset is unavailable or fails to load.
 */
export function AcademyLogo({
  name,
  academyId,
  slug,
  logoMode = "default",
  logoStoragePath,
  previewSrc,
  color,
  size = "table",
  alt,
  priority = false,
  className,
}: AcademyLogoProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const px = ACADEMY_LOGO_SIZES[size];
  const resolvedSrc =
    previewSrc ??
    resolveAcademyLogo({
      id: academyId,
      slug,
      logoMode,
      logoStoragePath,
    });

  const showImage = Boolean(resolvedSrc) && failedSrc !== resolvedSrc;
  const unoptimized =
    Boolean(resolvedSrc) &&
    (resolvedSrc!.startsWith("/api/") ||
      resolvedSrc!.startsWith("blob:") ||
      resolvedSrc!.startsWith("data:") ||
      resolvedSrc!.toLowerCase().includes(".svg"));

  if (!showImage) {
    return (
      <span
        role="img"
        aria-label={alt ?? `${name} logo`}
        dir="ltr"
        style={{
          width: px,
          height: px,
          ...(color ? { backgroundColor: color } : undefined),
        }}
        className={cn(
          "inline-flex shrink-0 select-none items-center justify-center font-semibold tracking-tight",
          FRAME_BY_SIZE[size],
          color ? "text-white" : "bg-foreground text-background",
          INITIALS_TEXT_BY_SIZE[size],
          className,
        )}
      >
        {academyInitials(name)}
      </span>
    );
  }

  return (
    <span
      style={{ width: px, height: px }}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden border border-border/80 bg-white",
        FRAME_BY_SIZE[size],
        className,
      )}
    >
      <Image
        src={resolvedSrc!}
        alt={alt ?? `${name} logo`}
        width={px}
        height={px}
        priority={priority}
        unoptimized={unoptimized}
        onError={() => setFailedSrc(resolvedSrc)}
        className="h-full w-full object-contain object-center"
      />
    </span>
  );
}
