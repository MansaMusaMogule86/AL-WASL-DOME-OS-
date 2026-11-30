"use client";

import {
  Building2Icon,
  CalendarPlusIcon,
  ExpandIcon,
  Minimize2Icon,
  PartyPopperIcon,
  SunIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { AcademyLogo } from "@/components/academies/academy-logo";
import { shortFacilityLabel } from "@/components/dashboard/executive/labels";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { AcademySummary } from "@/modules/academies/server/queries";
import type { LiveResourceCardData, LiveResourceState } from "@/modules/dashboard/server/executive";

const STATE_META: Record<
  LiveResourceState,
  { border: string; dot: string; labelColor: string; turfBg: string; pitchStroke: string; pitchTint: string }
> = {
  available: {
    border: "border-status-available/50",
    dot: "bg-status-available",
    labelColor: "text-status-available",
    turfBg: "#0d351d",
    pitchStroke: "#22C55E",
    pitchTint: "rgba(34, 197, 94, 0.14)",
  },
  booked: {
    border: "border-status-booked/50",
    dot: "bg-status-booked",
    labelColor: "text-status-booked",
    turfBg: "#281414",
    pitchStroke: "#EF4444",
    pitchTint: "rgba(239, 68, 68, 0.16)",
  },
  training: {
    border: "border-status-training/55",
    dot: "bg-status-training",
    labelColor: "text-status-training",
    turfBg: "#212812",
    pitchStroke: "#EAB308",
    pitchTint: "rgba(234, 179, 8, 0.16)",
  },
  game: {
    border: "border-status-game/50",
    dot: "bg-status-game",
    labelColor: "text-status-game",
    turfBg: "#111f30",
    pitchStroke: "#3B82F6",
    pitchTint: "rgba(59, 130, 246, 0.16)",
  },
  event: {
    border: "border-status-event/50",
    dot: "bg-status-event",
    labelColor: "text-status-event",
    turfBg: "#281322",
    pitchStroke: "#DB2777",
    pitchTint: "rgba(219, 39, 119, 0.16)",
  },
  maintenance: {
    border: "border-status-maintenance/50",
    dot: "bg-status-maintenance",
    labelColor: "text-muted-foreground",
    turfBg: "#1b1b1e",
    pitchStroke: "#71717A",
    pitchTint: "rgba(113, 113, 122, 0.10)",
  },
  hold: {
    border: "border-status-hold/55",
    dot: "bg-status-hold",
    labelColor: "text-status-hold",
    turfBg: "#261e10",
    pitchStroke: "#F59E0B",
    pitchTint: "rgba(245, 158, 11, 0.14)",
  },
  closed: {
    border: "border-border",
    dot: "bg-muted-foreground/70",
    labelColor: "text-muted-foreground",
    turfBg: "#18181b",
    pitchStroke: "#52525B",
    pitchTint: "rgba(82, 82, 91, 0.06)",
  },
  inactive: {
    border: "border-border opacity-70",
    dot: "bg-muted-foreground/50",
    labelColor: "text-muted-foreground",
    turfBg: "#18181b",
    pitchStroke: "#52525B",
    pitchTint: "rgba(82, 82, 91, 0.05)",
  },
};

/**
 * High-detail vertical portrait SVG football pitch (~1:2 aspect ratio):
 * goals at top & bottom, horizontal halfway line, alternating horizontal grass stripes,
 * penalty areas, 6-yard boxes, penalty spots, D-arcs, corner arcs, and dynamic status styling.
 */
export function FootballPitchSvg({ state, className }: { state: LiveResourceState; className?: string }) {
  const meta = STATE_META[state];
  const muted = state === "closed" || state === "inactive" || state === "maintenance";
  const lineOp = muted ? 0.34 : 0.86;
  const lineColor = `rgba(255,255,255,${lineOp})`;
  const stripeLight = `rgba(255,255,255,${muted ? 0.02 : 0.055})`;
  const stripeDark = `rgba(0,0,0,${muted ? 0.03 : 0.08})`;

  return (
    <svg
      viewBox="0 0 120 220"
      aria-hidden
      className={cn("h-full w-full", className)}
      preserveAspectRatio="xMidYMid meet"
    >
      {/* Base turf + status tint */}
      <rect x="2.5" y="2.5" width="115" height="215" rx="7" fill={meta.turfBg} />
      <rect x="2.5" y="2.5" width="115" height="215" rx="7" fill={meta.pitchTint} />

      {/* Alternating horizontal mowed grass bands */}
      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
        <rect
          key={i}
          x="10"
          y={12 + i * 19.6}
          width="100"
          height="19.6"
          fill={i % 2 === 0 ? stripeLight : stripeDark}
        />
      ))}

      {/* Outer touchlines & goal lines */}
      <rect x="10" y="12" width="100" height="196" rx="1.5" fill="none" stroke={lineColor} strokeWidth="1.4" />

      {/* Horizontal halfway line, center circle & center spot */}
      <line x1="10" y1="110" x2="110" y2="110" stroke={lineColor} strokeWidth="1.25" />
      <circle cx="60" cy="110" r="16" fill="none" stroke={lineColor} strokeWidth="1.25" />
      <circle cx="60" cy="110" r="2" fill={lineColor} />

      {/* Top goal, 6-yard box, 18-yard penalty area, penalty spot & D-arc */}
      <rect x="46" y="6" width="28" height="6" fill="none" stroke={`rgba(255,255,255,${lineOp * 0.72})`} strokeWidth="1.1" />
      <rect x="39" y="12" width="42" height="12" fill="none" stroke={lineColor} strokeWidth="1.1" />
      <rect x="26" y="12" width="68" height="32" fill="none" stroke={lineColor} strokeWidth="1.25" />
      <circle cx="60" cy="34" r="1.5" fill={lineColor} />
      <path d="M 46 44 A 15 15 0 0 0 74 44" fill="none" stroke={lineColor} strokeWidth="1.15" />

      {/* Bottom goal, 6-yard box, 18-yard penalty area, penalty spot & D-arc */}
      <rect x="46" y="208" width="28" height="6" fill="none" stroke={`rgba(255,255,255,${lineOp * 0.72})`} strokeWidth="1.1" />
      <rect x="39" y="196" width="42" height="12" fill="none" stroke={lineColor} strokeWidth="1.1" />
      <rect x="26" y="176" width="68" height="32" fill="none" stroke={lineColor} strokeWidth="1.25" />
      <circle cx="60" cy="186" r="1.5" fill={lineColor} />
      <path d="M 46 176 A 15 15 0 0 1 74 176" fill="none" stroke={lineColor} strokeWidth="1.15" />

      {/* Four corner arcs */}
      <path d="M 10 17 A 5 5 0 0 0 15 12" fill="none" stroke={lineColor} strokeWidth="1.05" />
      <path d="M 105 12 A 5 5 0 0 0 110 17" fill="none" stroke={lineColor} strokeWidth="1.05" />
      <path d="M 10 203 A 5 5 0 0 1 15 208" fill="none" stroke={lineColor} strokeWidth="1.05" />
      <path d="M 105 208 A 5 5 0 0 1 110 203" fill="none" stroke={lineColor} strokeWidth="1.05" />

      {/* Dynamic operational status border */}
      <rect x="2.5" y="2.5" width="115" height="215" rx="7" fill="none" stroke={meta.pitchStroke} strokeWidth="1.8" strokeOpacity="0.88" />
    </svg>
  );
}

function matchAcademy(contactName: string | null, academies: readonly AcademySummary[]): AcademySummary | null {
  if (!contactName) return null;
  const norm = contactName.trim().toLowerCase();
  return (
    academies.find((a) => norm.includes(a.nameEn.toLowerCase()) || (a.nameAr && norm.includes(a.nameAr.toLowerCase()))) ??
    null
  );
}

export function PitchStatusCard({
  resource,
  locale,
  academies,
  canCreateBooking,
  onBookResource,
  onInspectResource,
}: {
  resource: LiveResourceCardData;
  locale: "en" | "ar";
  academies: readonly AcademySummary[];
  canCreateBooking: boolean;
  onBookResource: (resourceId: string, start?: string, end?: string) => void;
  onInspectResource: (resourceId: string) => void;
}) {
  const t = useTranslations("executive");
  const meta = STATE_META[resource.state];
  const shortName = shortFacilityLabel(resource.nameEn, resource.nameAr, locale);
  const fullTitle = `${locale === "ar" ? resource.nameAr : resource.nameEn} (${resource.code})`;
  const timeFmt = (iso: string) => formatDateTime(new Date(iso), locale, undefined, { timeStyle: "short" });
  const matchedAcademy = matchAcademy(resource.currentBooking?.contactName ?? null, academies);

  // Concise single-line availability text (never truncated)
  const availabilityText = resource.currentBooking
    ? t("pitches.bookedUntil", { time: timeFmt(resource.currentBooking.end) })
    : resource.state === "available"
      ? t("pitches.availableNow")
      : resource.nextAvailableSlot
        ? resource.state === "closed"
          ? t("pitches.opensAt", { time: timeFmt(resource.nextAvailableSlot.start) })
          : t("pitches.nextSlotTime", { time: timeFmt(resource.nextAvailableSlot.start) })
        : t(`pitches.states.${resource.state}`);

  return (
    <article
      title={fullTitle}
      className={cn(
        "flex h-full min-w-0 flex-col justify-between gap-2 rounded-panel border bg-surface p-2.5 transition-colors",
        meta.border,
      )}
    >
      {/* Top: Complete Pitch Name + Compact Status Indicator */}
      <div className="grid gap-1 text-center">
        <h3 className="whitespace-nowrap text-[13px] font-semibold leading-tight text-foreground">
          {shortName}
        </h3>
        <span className={cn("inline-flex items-center justify-center gap-1.5 whitespace-nowrap text-[10px] font-semibold uppercase tracking-wide leading-none", meta.labelColor)}>
          <span className={cn("size-1.5 shrink-0 rounded-full", meta.dot)} aria-hidden />
          <span>{t(`pitches.states.${resource.state}`)}</span>
        </span>
      </div>

      {/* Center: Vertical Portrait Football Pitch (~1:2 aspect ratio) */}
      <button
        type="button"
        onClick={() => onInspectResource(resource.id)}
        aria-label={`${fullTitle} · ${availabilityText}`}
        className="relative mx-auto aspect-[6/11] h-[142px] shrink-0 overflow-hidden rounded-control focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <FootballPitchSvg state={resource.state} />
        {matchedAcademy ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black/25">
            <AcademyLogo
              academyId={matchedAcademy.id}
              slug={matchedAcademy.slug}
              name={locale === "ar" && matchedAcademy.nameAr ? matchedAcademy.nameAr : matchedAcademy.nameEn}
              color={matchedAcademy.color}
              logoMode={matchedAcademy.logoMode}
              logoStoragePath={matchedAcademy.logoStoragePath}
              size="dropdown"
            />
          </div>
        ) : null}
      </button>

      {/* Bottom: Availability + Booking Action */}
      <div className="grid gap-1.5">
        <p className="whitespace-nowrap text-center text-[11px] font-medium tabular-nums text-muted-foreground" dir="auto">
          {availabilityText}
        </p>
        {canCreateBooking && resource.nextAvailableSlot ? (
          <Button
            type="button"
            variant={resource.state === "available" ? "brand" : "outline"}
            size="sm"
            className="h-7 w-full gap-1 whitespace-nowrap px-2 text-[11px] font-semibold"
            onClick={() =>
              onBookResource(resource.id, resource.nextAvailableSlot?.start, resource.nextAvailableSlot?.end)
            }
          >
            <CalendarPlusIcon className="size-3 shrink-0" aria-hidden />
            {resource.state === "available" ? t("pitches.bookNow") : t("pitches.bookNext")}
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 w-full whitespace-nowrap px-2 text-[11px]"
            onClick={() => onInspectResource(resource.id)}
          >
            {t("pitches.inspect")}
          </Button>
        )}
      </div>
    </article>
  );
}

export function SecondaryFacilityCard({
  resource,
  locale,
  selected,
  onInspectResource,
}: {
  resource: LiveResourceCardData;
  locale: "en" | "ar";
  selected: boolean;
  onInspectResource: (resourceId: string) => void;
}) {
  const t = useTranslations("executive");
  const meta = STATE_META[resource.state];
  const shortName = shortFacilityLabel(resource.nameEn, resource.nameAr, locale);
  const fullTitle = `${locale === "ar" ? resource.nameAr : resource.nameEn} (${resource.code})`;
  const timeFmt = (iso: string) => formatDateTime(new Date(iso), locale, undefined, { timeStyle: "short" });
  const nameLower = resource.nameEn.toLowerCase();
  const Icon = nameLower.includes("party")
    ? PartyPopperIcon
    : nameLower.includes("outdoor")
      ? SunIcon
      : Building2Icon;

  return (
    <button
      type="button"
      title={fullTitle}
      aria-pressed={selected}
      onClick={() => onInspectResource(resource.id)}
      className={cn(
        "flex h-full min-w-0 items-center justify-between gap-2 rounded-control border bg-surface px-3 py-2 text-start transition-colors hover:border-brand/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand",
        selected ? "border-brand bg-brand/10" : meta.border,
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <Icon className="size-3.5 shrink-0 text-brand" aria-hidden />
        <div className="grid min-w-0 gap-0.5">
          <span className="whitespace-nowrap text-xs font-semibold leading-none text-foreground">{shortName}</span>
          <span className="whitespace-nowrap text-[11px] tabular-nums text-muted-foreground" dir="ltr">
            {resource.nextAvailableSlot ? timeFmt(resource.nextAvailableSlot.start) : t(`pitches.states.${resource.state}`)}
          </span>
        </div>
      </div>
      <span className={cn("size-2 shrink-0 rounded-full", meta.dot)} aria-label={t(`pitches.states.${resource.state}`)} />
    </button>
  );
}

export function DomeFacilityMap({
  indoorPitches,
  fullDome,
  locale,
  canCreateBooking,
  onBookResource,
  onSelectCalendarResource,
}: {
  indoorPitches: LiveResourceCardData[];
  fullDome: LiveResourceCardData | null;
  locale: "en" | "ar";
  canCreateBooking: boolean;
  onBookResource: (resourceId: string, start?: string, end?: string) => void;
  onSelectCalendarResource: (resourceId: string) => void;
}) {
  const t = useTranslations("executive");
  const [selectedId, setSelectedId] = useState<string>(indoorPitches[0]?.id ?? fullDome?.id ?? "");
  const all = fullDome ? [...indoorPitches, fullDome] : indoorPitches;
  const selected = all.find((r) => r.id === selectedId) ?? indoorPitches[0] ?? fullDome;
  const timeFmt = (iso: string) => formatDateTime(new Date(iso), locale, undefined, { timeStyle: "short" });
  const fullDomeBusy = Boolean(fullDome && fullDome.currentBooking && fullDome.currentBooking.sourceResourceCode === fullDome.code);

  return (
    <div className="grid gap-2.5 rounded-control border bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold">{t("map.title")}</span>
        {fullDome ? (
          <button
            type="button"
            onClick={() => setSelectedId(fullDome.id)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-control border px-2 py-0.5 text-[11px] font-medium transition-colors",
              selectedId === fullDome.id ? "border-brand bg-brand/15 text-foreground" : "bg-surface-raised text-muted-foreground",
            )}
          >
            <Building2Icon className="size-3 text-brand" aria-hidden />
            {shortFacilityLabel(fullDome.nameEn, fullDome.nameAr, locale)}
          </button>
        ) : null}
      </div>

      <div className="rounded-control border border-dashed border-border bg-[#0b1610] p-2">
        {fullDomeBusy ? (
          <div className="mb-2 rounded border border-status-booked/40 bg-status-booked/15 px-2.5 py-1 text-[11px] text-white">
            {t("map.fullDomeActive")}
          </div>
        ) : null}
        <div className="grid grid-cols-3 gap-2">
          {indoorPitches.map((p) => {
            const meta = STATE_META[p.state];
            const isSel = selected?.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedId(p.id)}
                className={cn(
                  "flex flex-col gap-1 rounded border p-1.5 text-start transition-colors",
                  isSel ? "border-brand bg-brand/10" : meta.border,
                )}
              >
                <span className="whitespace-nowrap text-center text-[11px] font-semibold text-white">
                  {shortFacilityLabel(p.nameEn, p.nameAr, locale)}
                </span>
                <div className="mx-auto aspect-[6/11] h-[146px]">
                  <FootballPitchSvg state={p.state} />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {selected ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="truncate text-muted-foreground">
            <strong className="text-foreground">{shortFacilityLabel(selected.nameEn, selected.nameAr, locale)}</strong>
            {" · "}
            {selected.nextAvailableSlot
              ? t("pitches.opensAt", { time: timeFmt(selected.nextAvailableSlot.start) })
              : t(`pitches.states.${selected.state}`)}
          </span>
          <div className="flex gap-1.5">
            <Button type="button" variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => onSelectCalendarResource(selected.id)}>
              {t("map.viewInCalendar")}
            </Button>
            {canCreateBooking && selected.nextAvailableSlot ? (
              <Button
                type="button"
                variant="brand"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => onBookResource(selected.id, selected.nextAvailableSlot?.start, selected.nextAvailableSlot?.end)}
              >
                {t("pitches.bookNow")}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export interface LivePitchStatusProps {
  resources: LiveResourceCardData[];
  academies: readonly AcademySummary[];
  locale: "en" | "ar";
  selectedResourceId?: string;
  canCreateBooking: boolean;
  onBookResource: (resourceId: string, start?: string, end?: string) => void;
  onSelectCalendarResource: (resourceId: string) => void;
}

export function LivePitchStatus({
  resources,
  academies,
  locale,
  selectedResourceId,
  canCreateBooking,
  onBookResource,
  onSelectCalendarResource,
}: LivePitchStatusProps) {
  const t = useTranslations("executive");
  const [mapOpen, setMapOpen] = useState(false);

  const primaryIndoor = resources.filter((r) => r.isPrimaryIndoor).slice(0, 3);
  const primaryIds = new Set(primaryIndoor.map((r) => r.id));
  const secondary = resources.filter((r) => !primaryIds.has(r.id));
  const fullDome = secondary.find((r) => r.units.length > 1) ?? null;
  const fullDomeSelected = Boolean(fullDome && selectedResourceId === fullDome.id);

  return (
    <Panel aria-labelledby="live-pitches-heading" data-tour="pitch-status" className="grid shrink-0 min-w-0 gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="live-pitches-heading" className="text-[15px] font-semibold tracking-tight">
          {t("pitches.title")}
        </h2>
        {primaryIndoor.length > 0 ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1 whitespace-nowrap px-2 text-[11px]"
            onClick={() => setMapOpen((v) => !v)}
            aria-expanded={mapOpen}
          >
            {mapOpen ? <Minimize2Icon className="size-3" aria-hidden /> : <ExpandIcon className="size-3" aria-hidden />}
            {mapOpen ? t("map.hideMap") : t("map.showMap")}
          </Button>
        ) : null}
      </div>

      {primaryIndoor.length > 0 ? (
        <div
          data-full-dome-grouped={fullDomeSelected ? "true" : "false"}
          className={cn(
            "grid gap-2 rounded-panel transition-colors",
            fullDomeSelected && "border border-brand/75 bg-brand/[0.06] p-2",
          )}
        >
          {fullDomeSelected && fullDome ? (
            <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] font-semibold text-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Building2Icon className="size-3.5 text-brand" aria-hidden />
                <span>{shortFacilityLabel(fullDome.nameEn, fullDome.nameAr, locale)}</span>
              </span>
              <span className="rounded bg-brand/20 px-1.5 py-0.5 text-[10px] font-semibold text-foreground tabular-nums">
                {fullDome.units.length} / {primaryIndoor.length}
              </span>
            </div>
          ) : null}
          <div className="grid gap-2.5 sm:grid-cols-3">
            {primaryIndoor.map((r, idx) => (
              <div key={r.id} data-tour={`pitch-card-${idx + 1}`} className="min-w-0">
                <PitchStatusCard
                  resource={r}
                  locale={locale}
                  academies={academies}
                  canCreateBooking={canCreateBooking}
                  onBookResource={onBookResource}
                  onInspectResource={onSelectCalendarResource}
                />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {mapOpen ? (
        <DomeFacilityMap
          indoorPitches={primaryIndoor}
          fullDome={fullDome}
          locale={locale}
          canCreateBooking={canCreateBooking}
          onBookResource={onBookResource}
          onSelectCalendarResource={onSelectCalendarResource}
        />
      ) : null}

      {secondary.length > 0 ? (
        <div data-tour="secondary-facilities" className="grid gap-2.5 sm:grid-cols-3">
          {secondary.map((r) => (
            <SecondaryFacilityCard
              key={r.id}
              resource={r}
              locale={locale}
              selected={selectedResourceId === r.id}
              onInspectResource={onSelectCalendarResource}
            />
          ))}
        </div>
      ) : null}
    </Panel>
  );
}
