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
  { border: string; dot: string; pill: string; turfBg: string; pitchStroke: string; pitchTint: string }
> = {
  available: {
    border: "border-status-available/55",
    dot: "bg-status-available",
    pill: "bg-status-available/15 text-status-available border-status-available/35",
    turfBg: "#0e331e",
    pitchStroke: "#22C55E",
    pitchTint: "rgba(34, 197, 94, 0.16)",
  },
  booked: {
    border: "border-status-booked/55",
    dot: "bg-status-booked",
    pill: "bg-status-booked/15 text-status-booked border-status-booked/35",
    turfBg: "#261414",
    pitchStroke: "#EF4444",
    pitchTint: "rgba(239, 68, 68, 0.18)",
  },
  training: {
    border: "border-status-training/60",
    dot: "bg-status-training",
    pill: "bg-status-training/15 text-status-training border-status-training/35",
    turfBg: "#1e2612",
    pitchStroke: "#EAB308",
    pitchTint: "rgba(234, 179, 8, 0.16)",
  },
  game: {
    border: "border-status-game/55",
    dot: "bg-status-game",
    pill: "bg-status-game/15 text-status-game border-status-game/35",
    turfBg: "#111e2e",
    pitchStroke: "#3B82F6",
    pitchTint: "rgba(59, 130, 246, 0.18)",
  },
  event: {
    border: "border-status-event/55",
    dot: "bg-status-event",
    pill: "bg-status-event/15 text-status-event border-status-event/35",
    turfBg: "#261220",
    pitchStroke: "#DB2777",
    pitchTint: "rgba(219, 39, 119, 0.18)",
  },
  maintenance: {
    border: "border-status-maintenance/55",
    dot: "bg-status-maintenance",
    pill: "bg-muted text-muted-foreground border-border",
    turfBg: "#1c1c1e",
    pitchStroke: "#71717A",
    pitchTint: "rgba(113, 113, 122, 0.12)",
  },
  hold: {
    border: "border-status-hold/60",
    dot: "bg-status-hold",
    pill: "bg-status-hold/15 text-status-hold border-status-hold/35",
    turfBg: "#261e10",
    pitchStroke: "#F59E0B",
    pitchTint: "rgba(245, 158, 11, 0.16)",
  },
  closed: {
    border: "border-border",
    dot: "bg-muted-foreground/60",
    pill: "bg-muted text-muted-foreground border-border",
    turfBg: "#18181b",
    pitchStroke: "#52525B",
    pitchTint: "rgba(82, 82, 91, 0.08)",
  },
  inactive: {
    border: "border-border opacity-70",
    dot: "bg-muted-foreground/50",
    pill: "bg-muted text-muted-foreground border-border",
    turfBg: "#18181b",
    pitchStroke: "#52525B",
    pitchTint: "rgba(82, 82, 91, 0.06)",
  },
};

export function FootballPitchSvg({ state, className }: { state: LiveResourceState; className?: string }) {
  const meta = STATE_META[state];
  const muted = state === "closed" || state === "inactive" || state === "maintenance";
  const lineOpacity = muted ? 0.35 : 0.78;
  return (
    <svg viewBox="0 0 240 128" aria-hidden className={cn("h-full w-full", className)} preserveAspectRatio="xMidYMid meet">
      <rect x="4" y="4" width="232" height="120" rx="8" fill={meta.turfBg} />
      <rect x="4" y="4" width="232" height="120" rx="8" fill={meta.pitchTint} />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <rect
          key={i}
          x={4 + i * 38.6}
          y="4"
          width="19.3"
          height="120"
          fill={`rgba(255,255,255,${muted ? 0.02 : 0.04})`}
        />
      ))}
      <rect x="12" y="12" width="216" height="104" rx="3" fill="none" stroke={`rgba(255,255,255,${lineOpacity})`} strokeWidth="1.5" />
      <line x1="120" y1="12" x2="120" y2="116" stroke={`rgba(255,255,255,${lineOpacity})`} strokeWidth="1.3" />
      <circle cx="120" cy="64" r="18" fill="none" stroke={`rgba(255,255,255,${lineOpacity})`} strokeWidth="1.3" />
      <circle cx="120" cy="64" r="2.2" fill={`rgba(255,255,255,${lineOpacity})`} />
      <rect x="12" y="34" width="32" height="60" fill="none" stroke={`rgba(255,255,255,${lineOpacity})`} strokeWidth="1.3" />
      <rect x="12" y="48" width="12" height="32" fill="none" stroke={`rgba(255,255,255,${lineOpacity})`} strokeWidth="1.1" />
      <rect x="196" y="34" width="32" height="60" fill="none" stroke={`rgba(255,255,255,${lineOpacity})`} strokeWidth="1.3" />
      <rect x="216" y="48" width="12" height="32" fill="none" stroke={`rgba(255,255,255,${lineOpacity})`} strokeWidth="1.1" />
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

  const statusLine = resource.currentBooking
    ? `${resource.currentBooking.contactName ?? resource.currentBooking.reference} · ${t("pitches.remaining", { mins: resource.currentBooking.remainingMinutes })}`
    : resource.nextAvailableSlot
      ? `${t("pitches.nextSlot")} ${timeFmt(resource.nextAvailableSlot.start)}`
      : t(`pitches.states.${resource.state}`);

  return (
    <article
      title={fullTitle}
      className={cn(
        "flex min-w-0 flex-col justify-between gap-2 rounded-panel border bg-surface p-2.5 transition-colors",
        meta.border,
      )}
    >
      <div className="flex items-center justify-between gap-1.5">
        <h3 className="truncate whitespace-nowrap text-xs font-semibold text-foreground">{shortName}</h3>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none",
            meta.pill,
          )}
        >
          <span className={cn("size-1.5 rounded-full", meta.dot)} aria-hidden />
          {t(`pitches.states.${resource.state}`)}
        </span>
      </div>

      <button
        type="button"
        onClick={() => onInspectResource(resource.id)}
        className="relative aspect-[15/8] w-full overflow-hidden rounded-control text-start focus-visible:outline-2 focus-visible:outline-brand"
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

      <p className="truncate whitespace-nowrap text-[11px] text-muted-foreground tabular-nums" dir="auto">
        {statusLine}
      </p>

      {canCreateBooking && resource.nextAvailableSlot ? (
        <Button
          type="button"
          variant={resource.state === "available" ? "brand" : "outline"}
          size="sm"
          className="h-7 w-full gap-1 whitespace-nowrap text-[11px] font-semibold"
          onClick={() =>
            onBookResource(resource.id, resource.nextAvailableSlot?.start, resource.nextAvailableSlot?.end)
          }
        >
          <CalendarPlusIcon className="size-3" aria-hidden />
          {resource.state === "available" ? t("pitches.bookNow") : t("pitches.bookNext")}
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 w-full whitespace-nowrap text-[11px]"
          onClick={() => onInspectResource(resource.id)}
        >
          {t("pitches.inspect")}
        </Button>
      )}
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
      onClick={() => onInspectResource(resource.id)}
      className={cn(
        "flex min-w-0 items-center justify-between gap-2 rounded-control border bg-surface px-2.5 py-2 text-start transition-colors hover:border-brand/60",
        meta.border,
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <Icon className="size-3.5 shrink-0 text-brand" aria-hidden />
        <div className="grid min-w-0">
          <span className="truncate whitespace-nowrap text-xs font-semibold">{shortName}</span>
          <span className="truncate whitespace-nowrap text-[10px] text-muted-foreground tabular-nums">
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
              "inline-flex items-center gap-1.5 rounded-control border px-2 py-0.5 text-[11px] font-medium",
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
                  "flex flex-col gap-1 rounded border p-1.5 text-start",
                  meta.border,
                  isSel && "ring-2 ring-brand",
                )}
              >
                <span className="truncate text-[11px] font-semibold text-white">
                  {shortFacilityLabel(p.nameEn, p.nameAr, locale)}
                </span>
                <div className="aspect-[15/8] w-full">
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
            {selected.nextAvailableSlot ? `${t("pitches.nextSlot")} ${timeFmt(selected.nextAvailableSlot.start)}` : t(`pitches.states.${selected.state}`)}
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
    <Panel aria-labelledby="live-pitches-heading" className="grid min-w-0 gap-3 p-3.5">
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

      {/* Three primary indoor pitch cards in one row */}
      {primaryIndoor.length > 0 ? (
        <div className="grid gap-2.5 sm:grid-cols-3">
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

      {/* Secondary facility cards (Full Dome, Outdoor, Party Area) */}
      {secondary.length > 0 ? (
        <div className="grid gap-2 sm:grid-cols-3">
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
    </Panel>
  );
}
