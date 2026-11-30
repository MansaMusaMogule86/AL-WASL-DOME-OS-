"use client";

import {
  Building2Icon,
  CalendarPlusIcon,
  ClockIcon,
  ExpandIcon,
  Minimize2Icon,
  PartyPopperIcon,
  SparklesIcon,
  SunIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { AcademyLogo } from "@/components/academies/academy-logo";
import { shortFacilityLabel } from "@/components/dashboard/executive/labels";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/dates";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { AcademySummary } from "@/modules/academies/server/queries";
import type { LiveResourceCardData, LiveResourceState } from "@/modules/dashboard/server/executive";

/**
 * Live Pitch Status as a site map of Al Wasl Dome (owner-confirmed layout, 2026-11-30): the dome holds three indoor
 * pitches side by side (combinable into one 9-a-side Full Dome), two outdoor pitches stand beside it, plus the party
 * area. Every tile is a live status card; the strip under each one is today's timeline with a "now" marker.
 * Availability itself always comes from the booking engine (shared units, buffers, hours) — this view only reads it.
 */

const STATE_META: Record<
  LiveResourceState,
  { border: string; dot: string; labelColor: string; turfBg: string; pitchStroke: string; pitchTint: string; bar: string }
> = {
  available: { border: "border-status-available/50", dot: "bg-status-available", labelColor: "text-status-available", turfBg: "#0d351d", pitchStroke: "#22C55E", pitchTint: "rgba(34,197,94,0.14)", bar: "bg-status-available" },
  booked: { border: "border-status-booked/50", dot: "bg-status-booked", labelColor: "text-status-booked", turfBg: "#281414", pitchStroke: "#EF4444", pitchTint: "rgba(239,68,68,0.16)", bar: "bg-status-booked" },
  training: { border: "border-status-training/55", dot: "bg-status-training", labelColor: "text-status-training", turfBg: "#212812", pitchStroke: "#EAB308", pitchTint: "rgba(234,179,8,0.16)", bar: "bg-status-training" },
  game: { border: "border-status-game/50", dot: "bg-status-game", labelColor: "text-status-game", turfBg: "#111f30", pitchStroke: "#3B82F6", pitchTint: "rgba(59,130,246,0.16)", bar: "bg-status-game" },
  event: { border: "border-status-event/50", dot: "bg-status-event", labelColor: "text-status-event", turfBg: "#281322", pitchStroke: "#DB2777", pitchTint: "rgba(219,39,119,0.16)", bar: "bg-status-event" },
  maintenance: { border: "border-status-maintenance/50", dot: "bg-status-maintenance", labelColor: "text-muted-foreground", turfBg: "#1b1b1e", pitchStroke: "#71717A", pitchTint: "rgba(113,113,122,0.10)", bar: "bg-status-maintenance" },
  hold: { border: "border-status-hold/55", dot: "bg-status-hold", labelColor: "text-status-hold", turfBg: "#261e10", pitchStroke: "#F59E0B", pitchTint: "rgba(245,158,11,0.14)", bar: "bg-status-hold" },
  closed: { border: "border-border", dot: "bg-muted-foreground/70", labelColor: "text-muted-foreground", turfBg: "#18181b", pitchStroke: "#52525B", pitchTint: "rgba(82,82,91,0.06)", bar: "bg-muted-foreground/60" },
  inactive: { border: "border-border opacity-70", dot: "bg-muted-foreground/50", labelColor: "text-muted-foreground", turfBg: "#18181b", pitchStroke: "#52525B", pitchTint: "rgba(82,82,91,0.05)", bar: "bg-muted-foreground/50" },
};

const KIND_BAR: Record<string, string> = {
  academy: "bg-status-training", game: "bg-status-game", event: "bg-status-event", maintenance: "bg-status-maintenance",
};

/** Football pitch artwork; `landscape` turns it sideways (indoor pitches sit side by side across the dome). */
export function FootballPitchSvg({ state, className, landscape = false }: { state: LiveResourceState; className?: string; landscape?: boolean }) {
  const meta = STATE_META[state];
  const muted = state === "closed" || state === "inactive" || state === "maintenance";
  const lineOp = muted ? 0.34 : 0.86;
  const lineColor = `rgba(255,255,255,${lineOp})`;
  const stripeLight = `rgba(255,255,255,${muted ? 0.02 : 0.055})`;
  const stripeDark = `rgba(0,0,0,${muted ? 0.03 : 0.08})`;
  return (
    <svg viewBox={landscape ? "0 0 220 120" : "0 0 120 220"} aria-hidden className={cn("h-full w-full", className)} preserveAspectRatio="none">
      <g transform={landscape ? "translate(0,120) rotate(-90)" : undefined}>
        <rect x="2.5" y="2.5" width="115" height="215" rx="7" fill={meta.turfBg} />
        <rect x="2.5" y="2.5" width="115" height="215" rx="7" fill={meta.pitchTint} />
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
          <rect key={i} x="10" y={12 + i * 19.6} width="100" height="19.6" fill={i % 2 === 0 ? stripeLight : stripeDark} />
        ))}
        <rect x="10" y="12" width="100" height="196" rx="1.5" fill="none" stroke={lineColor} strokeWidth="1.4" />
        <line x1="10" y1="110" x2="110" y2="110" stroke={lineColor} strokeWidth="1.25" />
        <circle cx="60" cy="110" r="16" fill="none" stroke={lineColor} strokeWidth="1.25" />
        <circle cx="60" cy="110" r="2" fill={lineColor} />
        <rect x="46" y="6" width="28" height="6" fill="none" stroke={`rgba(255,255,255,${lineOp * 0.72})`} strokeWidth="1.1" />
        <rect x="39" y="12" width="42" height="12" fill="none" stroke={lineColor} strokeWidth="1.1" />
        <rect x="26" y="12" width="68" height="32" fill="none" stroke={lineColor} strokeWidth="1.25" />
        <path d="M 46 44 A 15 15 0 0 0 74 44" fill="none" stroke={lineColor} strokeWidth="1.15" />
        <rect x="46" y="208" width="28" height="6" fill="none" stroke={`rgba(255,255,255,${lineOp * 0.72})`} strokeWidth="1.1" />
        <rect x="39" y="196" width="42" height="12" fill="none" stroke={lineColor} strokeWidth="1.1" />
        <rect x="26" y="176" width="68" height="32" fill="none" stroke={lineColor} strokeWidth="1.25" />
        <path d="M 46 176 A 15 15 0 0 1 74 176" fill="none" stroke={lineColor} strokeWidth="1.15" />
        <rect x="2.5" y="2.5" width="115" height="215" rx="7" fill="none" stroke={meta.pitchStroke} strokeWidth="1.8" strokeOpacity="0.88" />
      </g>
    </svg>
  );
}

function matchAcademy(contactName: string | null, academies: readonly AcademySummary[]): AcademySummary | null {
  if (!contactName) return null;
  const norm = contactName.trim().toLowerCase();
  return academies.find((a) => norm.includes(a.nameEn.toLowerCase()) || (a.nameAr && norm.includes(a.nameAr.toLowerCase()))) ?? null;
}

const kindOf = (r: LiveResourceCardData) => {
  const n = `${r.nameEn} ${r.code} ${r.facilityCategory}`.toLowerCase();
  if (n.includes("party")) return "party" as const;
  if (n.includes("outdoor")) return "outdoor" as const;
  if (r.units.length > 1) return "fullDome" as const;
  return r.isPrimaryIndoor ? ("indoor" as const) : ("other" as const);
};

/** Live clock so countdowns and the "now" marker move without a reload. */
function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Today's strip: booked blocks (coloured by kind) over open hours, with a now marker. */
function DayStrip({ r, now }: { r: LiveResourceCardData; now: number }) {
  if (r.timeline.length === 0 && r.todayOpenMinutes === 0) return null;
  const starts = r.timeline.map((s) => Date.parse(s.start));
  const ends = r.timeline.map((s) => Date.parse(s.end));
  // Dubai business day (UTC+4, no DST): opening hours window 08:00 → 02:00 next day.
  const DAY = 86_400_000, OFFSET = 4 * 3_600_000;
  const day0 = Math.floor((now + OFFSET) / DAY) * DAY - OFFSET;
  const from = Math.min(day0 + 8 * 3_600_000, ...starts);
  const to = Math.max(day0 + 26 * 3_600_000, ...ends);
  const pct = (t: number) => `${Math.max(0, Math.min(100, ((t - from) / (to - from)) * 100))}%`;
  return (
    <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/10" aria-hidden>
      {r.timeline.map((s, i) => (
        <span key={i} className={cn("absolute inset-y-0 rounded-full", KIND_BAR[s.kind] ?? "bg-status-booked")}
          style={{ left: pct(Date.parse(s.start)), width: `calc(${pct(Date.parse(s.end))} - ${pct(Date.parse(s.start))})` }} />
      ))}
      {now >= from && now <= to ? <span className="absolute inset-y-[-2px] w-0.5 bg-white" style={{ left: pct(now) }} /> : null}
    </div>
  );
}

function statusLine(r: LiveResourceCardData, now: number, t: ReturnType<typeof useTranslations>, timeFmt: (iso: string) => string) {
  if (r.currentBooking) {
    const mins = Math.max(1, Math.round((Date.parse(r.currentBooking.end) - now) / 60_000));
    return mins <= 15 ? t("pitches.endsIn", { mins }) : t("pitches.bookedUntil", { time: timeFmt(r.currentBooking.end) });
  }
  if (r.state === "available") {
    return r.nextScheduledBooking ? t("pitches.freeUntil", { time: timeFmt(r.nextScheduledBooking.start) }) : t("pitches.freeRestOfDay");
  }
  if (r.nextAvailableSlot) return r.state === "closed" ? t("pitches.opensAt", { time: timeFmt(r.nextAvailableSlot.start) }) : t("pitches.nextSlotTime", { time: timeFmt(r.nextAvailableSlot.start) });
  return t(`pitches.states.${r.state}`);
}

function Zone({ r, locale, academies, now, selected, onSelect, orientation, big, tour, compact = false }: {
  r: LiveResourceCardData; locale: "en" | "ar"; academies: readonly AcademySummary[]; now: number; selected: boolean;
  onSelect: (id: string) => void; orientation: "landscape" | "portrait" | "none"; big: boolean; tour?: string; compact?: boolean;
}) {
  const t = useTranslations("executive");
  const meta = STATE_META[r.state];
  const timeFmt = (iso: string) => formatDateTime(new Date(iso), locale, undefined, { timeStyle: "short" });
  const academy = matchAcademy(r.currentBooking?.contactName ?? null, academies);
  const line = statusLine(r, now, t, timeFmt);
  const util = r.todayOpenMinutes > 0 ? Math.round((r.todayBookedMinutes / r.todayOpenMinutes) * 100) : 0;
  const name = shortFacilityLabel(r.nameEn, r.nameAr, locale);
  const Icon = kindOf(r) === "party" ? PartyPopperIcon : null;
  return (
    <button type="button" data-tour={tour} onClick={() => onSelect(r.id)} aria-pressed={selected}
      aria-label={`${locale === "ar" ? r.nameAr : r.nameEn} · ${t(`pitches.states.${r.state}`)} · ${line}`}
      className={cn("group relative flex min-w-0 flex-col gap-1.5 rounded-control border bg-black/30 p-2 text-start transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand",
        selected ? "border-brand ring-1 ring-brand" : meta.border, "hover:border-brand/70")}>
      <div className={cn("flex gap-x-2 gap-y-0.5", compact ? "flex-col" : "items-center justify-between")}>
        <span className="flex min-w-0 items-center gap-1.5 text-[12px] font-semibold text-white">
          {Icon ? <Icon className="size-3.5 shrink-0 text-brand" aria-hidden /> : null}
          <span className="truncate">{name}</span>
        </span>
        <span className={cn("inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold uppercase tracking-wide", meta.labelColor)}>
          <span className={cn("size-1.5 rounded-full", meta.dot, r.state !== "available" && r.state !== "closed" && "animate-pulse")} aria-hidden />
          {t(`pitches.states.${r.state}`)}
        </span>
      </div>
      {orientation !== "none" ? (
        <div className={cn("relative overflow-hidden rounded",
          orientation === "landscape" ? cn("flex-1", big ? "min-h-24" : "min-h-16") : (big ? "h-44" : "h-32"))}>
          <FootballPitchSvg state={r.state} landscape={orientation === "landscape"} />
          {academy ? (
            <div className="absolute inset-0 flex items-center justify-center bg-black/30">
              <AcademyLogo academyId={academy.id} slug={academy.slug} name={locale === "ar" && academy.nameAr ? academy.nameAr : academy.nameEn}
                color={academy.color} logoMode={academy.logoMode} logoStoragePath={academy.logoStoragePath} size="dropdown" />
            </div>
          ) : r.currentBooking?.contactName ? (
            <span className="absolute inset-x-1 bottom-1 truncate rounded bg-black/55 px-1.5 py-0.5 text-center text-[10px] text-white">{r.currentBooking.contactName}</span>
          ) : null}
        </div>
      ) : null}
      <div className={cn("flex gap-x-2 text-[11px] leading-snug tabular-nums text-white/75", compact ? "flex-col" : "items-center justify-between")}>
        <span className={compact ? undefined : "truncate"} dir="auto">{line}</span>
        {r.todayOpenMinutes > 0 ? <span className="shrink-0 text-white/55">{t("pitches.utilization", { pct: util })}</span> : null}
      </div>
      <DayStrip r={r} now={now} />
    </button>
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

export function LivePitchStatus({ resources, academies, locale, selectedResourceId, canCreateBooking, onBookResource, onSelectCalendarResource }: LivePitchStatusProps) {
  const t = useTranslations("executive");
  const now = useNow();
  const [big, setBig] = useState(false);
  const indoor = resources.filter((r) => kindOf(r) === "indoor").slice(0, 3);
  const fullDome = resources.find((r) => kindOf(r) === "fullDome") ?? null;
  const outdoor = resources.filter((r) => kindOf(r) === "outdoor").sort((a, b) => a.nameEn.localeCompare(b.nameEn, "en", { numeric: true }));
  const others = resources.filter((r) => kindOf(r) === "party" || kindOf(r) === "other");
  const all = [...indoor, ...outdoor, ...others];
  const [selId, setSelId] = useState<string>(selectedResourceId ?? indoor[0]?.id ?? all[0]?.id ?? "");
  const selected = resources.find((r) => r.id === selId) ?? null;
  const timeFmt = (iso: string) => formatDateTime(new Date(iso), locale, undefined, { timeStyle: "short" });
  const select = (id: string) => setSelId(id);

  // ------------------------------------------------------------------ insights
  const pitches = [...indoor, ...outdoor];
  const freeNow = pitches.filter((r) => r.state === "available").length;
  const fullDomeInUse = Boolean(fullDome?.currentBooking && fullDome.currentBooking.sourceResourceCode === fullDome.code);
  const endingSoon = all.filter((r) => r.currentBooking && Date.parse(r.currentBooking.end) - now <= 15 * 60_000)
    .sort((a, b) => Date.parse(a.currentBooking!.end) - Date.parse(b.currentBooking!.end))[0] ?? null;
  const nextArrival = all.filter((r) => r.nextScheduledBooking).map((r) => ({ r, at: Date.parse(r.nextScheduledBooking!.start) }))
    .sort((a, b) => a.at - b.at)[0] ?? null;
  const name = (r: LiveResourceCardData) => shortFacilityLabel(r.nameEn, r.nameAr, locale);
  const fullDomeText = !fullDome ? null
    : fullDomeInUse ? t("smart.fullDomeInUse", { time: timeFmt(fullDome.currentBooking!.end) })
    : fullDome.state === "available" && indoor.every((p) => p.state === "available") ? t("smart.fullDomeFree")
    : fullDome.nextAvailableSlot ? t("smart.fullDomeNext", { time: timeFmt(fullDome.nextAvailableSlot.start) })
    : t("smart.fullDomeBlocked");
  const priceText = (r: LiveResourceCardData) => {
    const p = r.nextAvailableSlot;
    return p?.priceMinor && p.currency && isCurrencyCode(p.currency) ? formatMoney(money(BigInt(p.priceMinor), p.currency), locale) : null;
  };

  return (
    <Panel aria-labelledby="live-pitches-heading" data-tour="pitch-status" className="grid min-w-0 shrink-0 gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="live-pitches-heading" className="text-[15px] font-semibold tracking-tight">{t("pitches.title")}</h2>
        <Button type="button" variant="outline" size="sm" className="h-7 gap-1 whitespace-nowrap px-2 text-[11px]" onClick={() => setBig((v) => !v)} aria-expanded={big}>
          {big ? <Minimize2Icon className="size-3" aria-hidden /> : <ExpandIcon className="size-3" aria-hidden />}
          {big ? t("map.hideMap") : t("map.showMap")}
        </Button>
      </div>

      {/* Smart summary */}
      <ul className="flex flex-wrap gap-1.5 text-[11px]" aria-label={t("smart.label")}>
        <li className="inline-flex items-center gap-1 rounded-full border bg-surface px-2 py-0.5"><SparklesIcon className="size-3 text-brand" aria-hidden />{t("smart.freeNow", { free: freeNow, total: pitches.length })}</li>
        {fullDomeText ? <li className="inline-flex items-center gap-1 rounded-full border bg-surface px-2 py-0.5"><Building2Icon className="size-3 text-brand" aria-hidden />{fullDomeText}</li> : null}
        {endingSoon ? <li className="inline-flex items-center gap-1 rounded-full border border-status-hold/50 bg-status-hold/10 px-2 py-0.5"><ClockIcon className="size-3" aria-hidden />
          {t("smart.endingSoon", { name: name(endingSoon), mins: Math.max(1, Math.round((Date.parse(endingSoon.currentBooking!.end) - now) / 60_000)) })}</li> : null}
        {nextArrival ? <li className="inline-flex items-center gap-1 rounded-full border bg-surface px-2 py-0.5"><CalendarPlusIcon className="size-3 text-brand" aria-hidden />
          {t("smart.nextArrival", { name: name(nextArrival.r), time: timeFmt(nextArrival.r.nextScheduledBooking!.start) })}</li> : null}
      </ul>

      {/* Site map: dome (3 indoor pitches across) | outdoor pitches | party area */}
      <div className="grid gap-2.5 rounded-panel border border-dashed bg-[#0b1610] p-2.5 md:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <div className={cn("relative grid gap-2 rounded-[18px] border-2 p-2", fullDomeInUse ? "border-status-booked/70 bg-status-booked/10" : "border-white/15 bg-white/[0.03]")}>
          <div className="flex items-center justify-between gap-2 px-1 text-[11px] font-semibold uppercase tracking-wide text-white/70">
            <span className="inline-flex items-center gap-1.5"><Building2Icon className="size-3.5 text-brand" aria-hidden />{t("map.indoorDome")}</span>
            {fullDome ? (
              <button type="button" onClick={() => select(fullDome.id)} aria-pressed={selId === fullDome.id}
                className={cn("rounded-full border px-2 py-0.5 text-[10px] normal-case tracking-normal", selId === fullDome.id ? "border-brand bg-brand/20 text-white" : "border-white/20 text-white/80 hover:border-brand/60")}>
                {t("map.fullDomeMode")}
              </button>
            ) : null}
          </div>
          {fullDomeInUse && fullDome ? (
            <div className="rounded border border-status-booked/50 bg-status-booked/20 px-2 py-1 text-[11px] text-white">
              {t("map.fullDomeActive")} {fullDome.currentBooking?.contactName ? `· ${fullDome.currentBooking.contactName}` : ""}
            </div>
          ) : null}
          {indoor.map((r, i) => (
            <Zone key={r.id} r={r} locale={locale} academies={academies} now={now} selected={selId === r.id || selId === fullDome?.id}
              onSelect={select} orientation="landscape" big={big} tour={`pitch-card-${i + 1}`} />
          ))}
        </div>
        <div className="grid content-start gap-2.5" data-tour="secondary-facilities">
          {outdoor.length ? (
            <div className="grid gap-2 rounded-control border border-white/10 p-2">
              <span className="inline-flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-white/70"><SunIcon className="size-3.5 text-brand" aria-hidden />{t("map.outdoor")}</span>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-1">
                {outdoor.map((r) => <Zone key={r.id} r={r} locale={locale} academies={academies} now={now} selected={selId === r.id} onSelect={select} orientation="portrait" big={big} compact />)}
              </div>
            </div>
          ) : null}
          {others.map((r) => <Zone key={r.id} r={r} locale={locale} academies={academies} now={now} selected={selId === r.id} onSelect={select} orientation="none" big={big} compact />)}
        </div>
      </div>

      {/* Selected zone: details + actions */}
      {selected ? (
        <div className="grid gap-2 rounded-control border bg-surface p-3 text-xs sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" aria-live="polite">
          <div className="grid min-w-0 gap-1">
            <span className="text-sm font-semibold">{locale === "ar" ? selected.nameAr : selected.nameEn}
              {selected.capacityPlayers ? <span className="ms-2 text-xs font-normal text-muted-foreground">{t("details.players", { n: selected.capacityPlayers })}</span> : null}</span>
            <span className="text-muted-foreground">
              {selected.currentBooking
                ? t("details.current", { who: selected.currentBooking.contactName ?? selected.currentBooking.reference, until: timeFmt(selected.currentBooking.end) })
                : t("details.noneNow")}
              {selected.nextScheduledBooking ? ` · ${t("details.next", { time: timeFmt(selected.nextScheduledBooking.start), who: selected.nextScheduledBooking.contactName ?? "—" })}` : ""}
            </span>
            {selected.nextAvailableSlot ? (
              <span className="text-muted-foreground">{t("details.nextFree", { time: timeFmt(selected.nextAvailableSlot.start) })}{priceText(selected) ? ` · ${t("details.from", { price: priceText(selected)! })}` : ""}</span>
            ) : null}
            {kindOf(selected) === "fullDome" ? <span className="text-muted-foreground">{t("details.fullDomeRule")}</span> : null}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" variant="outline" size="sm" className="h-8 text-[11px]" onClick={() => onSelectCalendarResource(selected.id)}>{t("map.viewInCalendar")}</Button>
            {canCreateBooking && selected.nextAvailableSlot ? (
              <Button type="button" variant="brand" size="sm" className="h-8 gap-1 text-[11px]" onClick={() => onBookResource(selected.id, selected.nextAvailableSlot?.start, selected.nextAvailableSlot?.end)}>
                <CalendarPlusIcon className="size-3" aria-hidden />{selected.state === "available" ? t("pitches.bookNow") : t("pitches.bookNext")}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </Panel>
  );
}
