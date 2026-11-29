"use client";

import {
  Building2Icon,
  CalendarPlusIcon,
  ClockIcon,
  ExpandIcon,
  Minimize2Icon,
  PartyPopperIcon,
  SunIcon,
  UsersIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { AcademyLogo } from "@/components/academies/academy-logo";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { AcademySummary } from "@/modules/academies/server/queries";
import type { LiveResourceCardData, LiveResourceState } from "@/modules/dashboard/server/executive";

const STATE_META: Record<
  LiveResourceState,
  { border: string; dot: string; pill: string; pitchStroke: string; pitchGlow: string }
> = {
  available: {
    border: "border-status-available/65",
    dot: "bg-status-available",
    pill: "bg-status-available/15 text-status-available border-status-available/40",
    pitchStroke: "#22C55E",
    pitchGlow: "rgba(34, 197, 94, 0.14)",
  },
  booked: {
    border: "border-status-booked/65",
    dot: "bg-status-booked",
    pill: "bg-status-booked/15 text-status-booked border-status-booked/40",
    pitchStroke: "#EF4444",
    pitchGlow: "rgba(239, 68, 68, 0.14)",
  },
  training: {
    border: "border-status-training/70",
    dot: "bg-status-training",
    pill: "bg-status-training/15 text-status-training border-status-training/40",
    pitchStroke: "#EAB308",
    pitchGlow: "rgba(234, 179, 8, 0.15)",
  },
  game: {
    border: "border-status-game/65",
    dot: "bg-status-game",
    pill: "bg-status-game/15 text-status-game border-status-game/40",
    pitchStroke: "#3B82F6",
    pitchGlow: "rgba(59, 130, 246, 0.15)",
  },
  event: {
    border: "border-status-event/65",
    dot: "bg-status-event",
    pill: "bg-status-event/15 text-status-event border-status-event/40",
    pitchStroke: "#DB2777",
    pitchGlow: "rgba(219, 39, 119, 0.15)",
  },
  maintenance: {
    border: "border-status-maintenance/60",
    dot: "bg-status-maintenance",
    pill: "bg-muted text-muted-foreground border-border",
    pitchStroke: "#71717A",
    pitchGlow: "rgba(113, 113, 122, 0.12)",
  },
  hold: {
    border: "border-status-hold/65",
    dot: "bg-status-hold",
    pill: "bg-status-hold/15 text-status-hold border-status-hold/40",
    pitchStroke: "#F59E0B",
    pitchGlow: "rgba(245, 158, 11, 0.15)",
  },
  closed: {
    border: "border-border",
    dot: "bg-muted-foreground/60",
    pill: "bg-muted text-muted-foreground border-border",
    pitchStroke: "#52525B",
    pitchGlow: "rgba(82, 82, 91, 0.10)",
  },
  inactive: {
    border: "border-border opacity-70",
    dot: "bg-muted-foreground/50",
    pill: "bg-muted text-muted-foreground border-border",
    pitchStroke: "#52525B",
    pitchGlow: "rgba(82, 82, 91, 0.08)",
  },
};

/** Reusable crisp SVG football pitch graphic with turf striping and status-colored linework. */
export function FootballPitchSvg({ state, className }: { state: LiveResourceState; className?: string }) {
  const meta = STATE_META[state];
  return (
    <svg
      viewBox="0 0 240 128"
      aria-hidden
      className={cn("h-full w-full", className)}
      preserveAspectRatio="xMidYMid meet"
    >
      {/* Subtle indoor turf base */}
      <rect x="4" y="4" width="232" height="120" rx="8" fill="#0d2618" />
      <rect x="4" y="4" width="232" height="120" rx="8" fill={meta.pitchGlow} />
      {/* Turf mowing stripes */}
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <rect
          key={i}
          x={4 + i * 38.6}
          y="4"
          width="19.3"
          height="120"
          fill="rgba(255,255,255,0.035)"
        />
      ))}
      {/* Pitch perimeter */}
      <rect x="12" y="12" width="216" height="104" rx="3" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="1.5" />
      {/* Halfway line & center circle */}
      <line x1="120" y1="12" x2="120" y2="116" stroke="rgba(255,255,255,0.65)" strokeWidth="1.4" />
      <circle cx="120" cy="64" r="18" fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth="1.4" />
      <circle cx="120" cy="64" r="2.2" fill="rgba(255,255,255,0.85)" />
      {/* Left penalty & goal box */}
      <rect x="12" y="34" width="32" height="60" fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth="1.4" />
      <rect x="12" y="48" width="12" height="32" fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth="1.2" />
      {/* Right penalty & goal box */}
      <rect x="196" y="34" width="32" height="60" fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth="1.4" />
      <rect x="216" y="48" width="12" height="32" fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth="1.2" />
      {/* Subtle status perimeter frame */}
      <rect x="4" y="4" width="232" height="120" rx="8" fill="none" stroke={meta.pitchStroke} strokeWidth="2" strokeOpacity="0.85" />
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

export interface PitchStatusCardProps {
  resource: LiveResourceCardData;
  locale: "en" | "ar";
  academies: readonly AcademySummary[];
  canCreateBooking: boolean;
  onBookResource: (resourceId: string, start?: string, end?: string) => void;
  onInspectResource: (resourceId: string) => void;
}

export function PitchStatusCard({
  resource,
  locale,
  academies,
  canCreateBooking,
  onBookResource,
  onInspectResource,
}: PitchStatusCardProps) {
  const t = useTranslations("executive");
  const meta = STATE_META[resource.state];
  const displayName = locale === "ar" ? resource.nameAr : resource.nameEn;
  const timeFmt = (iso: string) => formatDateTime(new Date(iso), locale, undefined, { timeStyle: "short" });
  const matchedAcademy = matchAcademy(resource.currentBooking?.contactName ?? null, academies);
  const sharedByOther =
    resource.currentBooking && resource.currentBooking.sourceResourceCode !== resource.code
      ? resource.currentBooking.sourceResourceCode
      : null;

  return (
    <article
      className={cn(
        "flex flex-col justify-between gap-3 rounded-panel border bg-surface-raised p-3.5 transition-colors",
        meta.border,
      )}
    >
      {/* Header: pitch name + status pill */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold">{displayName}</h3>
          <p className="font-mono text-[11px] text-muted-foreground" dir="ltr">
            {resource.code}
            {resource.capacityPlayers ? ` · ${resource.capacityPlayers}p` : ""}
          </p>
        </div>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
            meta.pill,
          )}
        >
          <span className={cn("size-1.5 rounded-full", meta.dot)} aria-hidden />
          {t(`pitches.states.${resource.state}`)}
        </span>
      </div>

      {/* Visual SVG football pitch */}
      <button
        type="button"
        onClick={() => onInspectResource(resource.id)}
        className="relative aspect-[15/8] w-full overflow-hidden rounded-control bg-[#0a1a10] text-start focus-visible:outline-2 focus-visible:outline-brand"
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
              size="widget"
            />
          </div>
        ) : null}
      </button>

      {/* Operational details */}
      <div className="grid gap-1 text-xs">
        {resource.currentBooking ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-medium">
                {resource.currentBooking.contactName ?? resource.currentBooking.reference}
              </span>
              <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular" dir="ltr">
                {t("pitches.remaining", { mins: resource.currentBooking.remainingMinutes })}
              </span>
            </div>
            <p className="text-muted-foreground" dir="ltr">
              {timeFmt(resource.currentBooking.start)} – {timeFmt(resource.currentBooking.end)}
              {sharedByOther ? ` · ${t("pitches.viaResource", { code: sharedByOther })}` : ""}
            </p>
          </>
        ) : resource.nextScheduledBooking ? (
          <div className="flex items-center justify-between gap-2 text-muted-foreground">
            <span className="truncate">{t("pitches.nextBooking")}</span>
            <span className="shrink-0 font-mono tabular" dir="ltr">
              {timeFmt(resource.nextScheduledBooking.start)}
            </span>
          </div>
        ) : (
          <p className="text-muted-foreground">{t("pitches.noActiveBooking")}</p>
        )}

        <div className="flex items-center justify-between gap-2 text-muted-foreground">
          <span className="inline-flex items-center gap-1 truncate">
            <ClockIcon className="size-3 shrink-0" aria-hidden />
            {t("pitches.nextSlot")}
          </span>
          <span className="shrink-0 font-mono tabular" dir="ltr">
            {resource.nextAvailableSlot ? timeFmt(resource.nextAvailableSlot.start) : "—"}
          </span>
        </div>
      </div>

      {/* Quick action */}
      <div className="flex items-center gap-2 pt-0.5">
        {canCreateBooking && resource.nextAvailableSlot ? (
          <Button
            type="button"
            variant={resource.state === "available" ? "brand" : "outline"}
            size="sm"
            className="h-8 flex-1 gap-1.5 text-xs font-semibold"
            onClick={() =>
              onBookResource(resource.id, resource.nextAvailableSlot?.start, resource.nextAvailableSlot?.end)
            }
          >
            <CalendarPlusIcon className="size-3.5" aria-hidden />
            {resource.state === "available" ? t("pitches.bookNow") : t("pitches.bookNext")}
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 flex-1 text-xs"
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
  onInspectResource,
}: {
  resource: LiveResourceCardData;
  locale: "en" | "ar";
  onInspectResource: (resourceId: string) => void;
}) {
  const t = useTranslations("executive");
  const meta = STATE_META[resource.state];
  const displayName = locale === "ar" ? resource.nameAr : resource.nameEn;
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
      onClick={() => onInspectResource(resource.id)}
      className={cn(
        "flex w-full items-center justify-between gap-3 rounded-panel border bg-surface-raised p-3 text-start transition-colors hover:border-brand/60",
        meta.border,
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-control border bg-surface text-foreground">
          <Icon className="size-4 text-brand" aria-hidden />
        </span>
        <div className="grid min-w-0 gap-0.5">
          <span className="truncate text-sm font-semibold">{displayName}</span>
          <span className="truncate text-xs text-muted-foreground">
            {resource.currentBooking
              ? `${resource.currentBooking.contactName ?? resource.currentBooking.reference} · ${timeFmt(resource.currentBooking.start)}`
              : resource.nextAvailableSlot
                ? `${t("pitches.nextSlot")}: ${timeFmt(resource.nextAvailableSlot.start)}`
                : t(`pitches.states.${resource.state}`)}
          </span>
        </div>
      </div>
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase",
          meta.pill,
        )}
      >
        <span className={cn("size-1.5 rounded-full", meta.dot)} aria-hidden />
        {t(`pitches.states.${resource.state}`)}
      </span>
    </button>
  );
}

/** Expandable interactive Dome interior map showing partition nets and Full Dome shared-unit lockouts. */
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
    <div className="grid gap-3 rounded-panel border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">{t("map.title")}</h3>
          <p className="text-xs text-muted-foreground">{t("map.subtitle")}</p>
        </div>
        {fullDome ? (
          <button
            type="button"
            onClick={() => setSelectedId(fullDome.id)}
            className={cn(
              "inline-flex items-center gap-2 rounded-control border px-2.5 py-1 text-xs font-medium",
              selectedId === fullDome.id ? "border-brand bg-brand/15 text-foreground" : "bg-surface-raised text-muted-foreground hover:text-foreground",
            )}
          >
            <Building2Icon className="size-3.5 text-brand" aria-hidden />
            {locale === "ar" ? fullDome.nameAr : fullDome.nameEn}
            <span className="font-mono text-[10px] uppercase">({t(`pitches.states.${fullDome.state}`)})</span>
          </button>
        ) : null}
      </div>

      {/* Dome roof schematic with partition nets */}
      <div className="relative rounded-panel border-2 border-dashed border-border bg-[#0b1610] p-3">
        {fullDomeBusy ? (
          <div className="mb-2 flex items-center justify-between rounded-control border border-status-booked/40 bg-status-booked/15 px-3 py-1.5 text-xs text-white">
            <span>{t("map.fullDomeActive")}</span>
            <span className="font-mono" dir="ltr">{fullDome?.units.join(" + ")}</span>
          </div>
        ) : null}

        <div className="grid gap-3 md:grid-cols-3">
          {indoorPitches.map((p, idx) => {
            const meta = STATE_META[p.state];
            const isSel = selected?.id === p.id;
            return (
              <div key={p.id} className="relative flex items-stretch gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedId(p.id)}
                  className={cn(
                    "flex flex-1 flex-col gap-2 rounded-control border p-2.5 text-start transition-all",
                    meta.border,
                    isSel ? "ring-2 ring-brand" : "opacity-90 hover:opacity-100",
                  )}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-white">
                    <span className="font-semibold">{locale === "ar" ? p.nameAr : p.nameEn}</span>
                    <span className={cn("inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-bold uppercase", meta.pill)}>
                      {t(`pitches.states.${p.state}`)}
                    </span>
                  </div>
                  <div className="aspect-[15/8] w-full">
                    <FootballPitchSvg state={p.state} />
                  </div>
                  <span className="font-mono text-[10px] text-white/70" dir="ltr">
                    {p.units.join(", ")}
                  </span>
                </button>
                {/* Partition net divider between indoor pitches */}
                {idx < indoorPitches.length - 1 ? (
                  <div
                    aria-hidden
                    title={t("map.partitionNet")}
                    className="hidden w-1 shrink-0 rounded-full border-e border-dashed border-white/25 md:block"
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      {selected ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border bg-surface-raised px-3.5 py-2.5 text-xs">
          <div className="grid gap-0.5">
            <span className="font-semibold text-foreground">
              {locale === "ar" ? selected.nameAr : selected.nameEn}{" "}
              <span className="font-mono text-muted-foreground" dir="ltr">({selected.units.join(" + ")})</span>
            </span>
            <span className="text-muted-foreground">
              {selected.currentBooking
                ? `${selected.currentBooking.contactName ?? selected.currentBooking.reference} · ${timeFmt(selected.currentBooking.start)} – ${timeFmt(selected.currentBooking.end)}`
                : selected.nextAvailableSlot
                  ? `${t("pitches.nextSlot")}: ${timeFmt(selected.nextAvailableSlot.start)}`
                  : t("pitches.noActiveBooking")}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => onSelectCalendarResource(selected.id)}>
              {t("map.viewInCalendar")}
            </Button>
            {canCreateBooking && selected.nextAvailableSlot ? (
              <Button
                type="button"
                variant="brand"
                size="sm"
                className="h-7 text-xs"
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
  canCreateBooking: boolean;
  onBookResource: (resourceId: string, start?: string, end?: string) => void;
  onSelectCalendarResource: (resourceId: string) => void;
}

export function LivePitchStatus({
  resources,
  academies,
  locale,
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

  return (
    <section aria-labelledby="live-pitches-heading" className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 id="live-pitches-heading" className="text-base font-semibold tracking-tight">
            {t("pitches.title")}
          </h2>
          <span className="inline-flex items-center gap-1 rounded-full border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground">
            <UsersIcon className="size-3" aria-hidden />
            {resources.length}
          </span>
        </div>
        {primaryIndoor.length > 0 ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 text-xs"
            onClick={() => setMapOpen((v) => !v)}
            aria-expanded={mapOpen}
          >
            {mapOpen ? <Minimize2Icon className="size-3.5" aria-hidden /> : <ExpandIcon className="size-3.5" aria-hidden />}
            {mapOpen ? t("map.hideMap") : t("map.showMap")}
          </Button>
        ) : null}
      </div>

      {/* Three prominent indoor pitch cards side-by-side */}
      {primaryIndoor.length > 0 ? (
        <div className="grid gap-3 md:grid-cols-3">
          {primaryIndoor.map((r) => (
            <PitchStatusCard
              key={r.id}
              resource={r}
              locale={locale}
              academies={academies}
              canCreateBooking={canCreateBooking}
              onBookResource={onBookResource}
              onInspectResource={onSelectCalendarResource}
            />
          ))}
        </div>
      ) : null}

      {/* Expandable interactive Dome facility map */}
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

      {/* Secondary facility cards (Full Dome, Outdoor Pitch, Party Area) */}
      {secondary.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {secondary.map((r) => (
            <SecondaryFacilityCard
              key={r.id}
              resource={r}
              locale={locale}
              onInspectResource={onSelectCalendarResource}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
