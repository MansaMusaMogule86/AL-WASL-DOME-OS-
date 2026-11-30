"use client";

import {
  Building2Icon,
  CalendarPlusIcon,
  ClockIcon,
  ExpandIcon,
  Grid3x3Icon,
  Minimize2Icon,
  PartyPopperIcon,
  SparklesIcon,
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
  if (r.layoutRole === "fullDome") return "fullDome" as const;
  if (r.layoutRole === "mini") return "mini" as const;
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
    <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
      {r.timeline.map((s, i) => (
        <span key={i} className={cn("absolute inset-y-0 rounded-full", KIND_BAR[s.kind] ?? "bg-status-booked")}
          style={{ left: pct(Date.parse(s.start)), width: `calc(${pct(Date.parse(s.end))} - ${pct(Date.parse(s.start))})` }} />
      ))}
      {now >= from && now <= to ? <span className="absolute inset-y-[-2px] w-0.5 bg-foreground" style={{ left: pct(now) }} /> : null}
    </div>
  );
}

function availabilityLine(r: LiveResourceCardData, now: number, t: ReturnType<typeof useTranslations>, timeFmt: (iso: string) => string) {
  if (r.currentBooking) {
    const mins = Math.max(1, Math.round((Date.parse(r.currentBooking.end) - now) / 60_000));
    return mins <= 15 ? t("pitches.endsIn", { mins }) : t("pitches.bookedUntil", { time: timeFmt(r.currentBooking.end) });
  }
  if (r.state === "available") {
    return r.nextScheduledBooking ? t("pitches.freeUntil", { time: timeFmt(r.nextScheduledBooking.start) }) : t("pitches.availableNow");
  }
  if (r.nextAvailableSlot) return r.state === "closed" ? t("pitches.opensAt", { time: timeFmt(r.nextAvailableSlot.start) }) : t("pitches.nextSlotTime", { time: timeFmt(r.nextAvailableSlot.start) });
  return t(`pitches.states.${r.state}`);
}

interface CardProps {
  r: LiveResourceCardData; locale: "en" | "ar"; academies: readonly AcademySummary[]; now: number; selected: boolean;
  canCreateBooking: boolean; big: boolean;
  onSelect: (id: string) => void; onBookResource: (resourceId: string, start?: string, end?: string) => void;
}

/** One facility card (same design as the original pitch cards): name, status, pitch artwork, availability, Book Now. */
function PitchCard({ r, locale, academies, now, selected, canCreateBooking, big, onSelect, onBookResource, orientation, tour, minis, selId }: CardProps & {
  orientation: "portrait" | "landscape" | "none"; tour?: string; minis?: LiveResourceCardData[]; selId?: string;
}) {
  const t = useTranslations("executive");
  const meta = STATE_META[r.state];
  const timeFmt = (iso: string) => formatDateTime(new Date(iso), locale, undefined, { timeStyle: "short" });
  const academy = matchAcademy(r.currentBooking?.contactName ?? null, academies);
  const line = availabilityLine(r, now, t, timeFmt);
  const name = shortFacilityLabel(r.nameEn, r.nameAr, locale);
  const fullTitle = `${locale === "ar" ? r.nameAr : r.nameEn} (${r.code})`;
  const busy = r.state !== "available" && r.state !== "closed" && r.state !== "inactive";
  const util = r.todayOpenMinutes > 0 ? Math.round((r.todayBookedMinutes / r.todayOpenMinutes) * 100) : 0;
  return (
    <article data-tour={tour} title={fullTitle}
      className={cn("flex h-full min-w-0 flex-col justify-between gap-2 rounded-panel border bg-surface p-2.5 transition-colors",
        selected ? "border-brand ring-1 ring-brand" : meta.border)}>
      <div className="grid gap-1 text-center">
        <h3 className="flex items-center justify-center gap-1.5 text-[13px] font-semibold leading-tight text-foreground">
          <span className="truncate">{name}</span>
        </h3>
        <span className={cn("inline-flex items-center justify-center gap-1.5 whitespace-nowrap text-[10px] font-semibold uppercase leading-none tracking-wide", meta.labelColor)}>
          <span className={cn("size-1.5 shrink-0 rounded-full", meta.dot, busy && "animate-pulse")} aria-hidden />
          {t(`pitches.states.${r.state}`)}
        </span>
      </div>

      {minis?.length && orientation === "portrait" ? (
        <div className={cn("mx-auto grid aspect-[6/11] shrink-0 gap-1", big ? "h-[190px]" : "h-[142px]")}
          style={{ gridTemplateRows: `repeat(${minis.length}, minmax(0, 1fr))` }} role="group" aria-label={t("map.splitGroup", { name })}>
          {minis.map((m) => {
            const tag = /(\d+[A-Z])$/.exec(m.code)?.[1] ?? shortFacilityLabel(m.nameEn, m.nameAr, locale);
            return (
              <button key={m.id} type="button" onClick={() => onSelect(m.id)} aria-pressed={selId === m.id}
                aria-label={`${shortFacilityLabel(m.nameEn, m.nameAr, locale)} · ${t(`pitches.states.${m.state}`)}`}
                className={cn("relative min-h-0 overflow-hidden rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-brand",
                  selId === m.id && "ring-2 ring-brand")}>
                <FootballPitchSvg state={m.state} landscape />
                <span className="absolute start-1 top-0.5 rounded bg-black/55 px-1 text-[9px] font-semibold leading-tight text-white">{tag}</span>
                <span className={cn("absolute end-1 top-1 size-1.5 rounded-full", STATE_META[m.state].dot)} aria-hidden />
              </button>
            );
          })}
        </div>
      ) : orientation !== "none" ? (
        <button type="button" onClick={() => onSelect(r.id)} aria-pressed={selected} aria-label={`${fullTitle} · ${line}`}
          className={cn("relative mx-auto shrink-0 overflow-hidden rounded-control focus:outline-none focus-visible:ring-2 focus-visible:ring-brand",
            orientation === "portrait" ? cn("aspect-[6/11]", big ? "h-[190px]" : "h-[142px]") : cn("aspect-[11/6] w-full", big ? "max-w-[280px]" : "max-w-[220px]"))}>
          <FootballPitchSvg state={r.state} landscape={orientation === "landscape"} />
          {academy ? (
            <div className="absolute inset-0 flex items-center justify-center bg-black/25">
              <AcademyLogo academyId={academy.id} slug={academy.slug} name={locale === "ar" && academy.nameAr ? academy.nameAr : academy.nameEn}
                color={academy.color} logoMode={academy.logoMode} logoStoragePath={academy.logoStoragePath} size="dropdown" />
            </div>
          ) : r.currentBooking?.contactName ? (
            <span className="absolute inset-x-1 bottom-1 truncate rounded bg-black/60 px-1.5 py-0.5 text-center text-[10px] text-white">{r.currentBooking.contactName}</span>
          ) : null}
        </button>
      ) : (
        <button type="button" onClick={() => onSelect(r.id)} aria-pressed={selected} aria-label={`${fullTitle} · ${line}`}
          className={cn("mx-auto grid w-full flex-1 place-items-center rounded-control border border-dashed py-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand", meta.border)}>
          <PartyPopperIcon className="size-7 text-brand" aria-hidden />
        </button>
      )}

      <div className="grid gap-1.5">
        <p className="text-center text-[11px] font-medium leading-snug tabular-nums text-muted-foreground" dir="auto">{line}</p>
        <DayStrip r={r} now={now} />
        {big && r.todayOpenMinutes > 0 ? <p className="text-center text-[10px] tabular-nums text-muted-foreground">{t("pitches.utilization", { pct: util })}</p> : null}
        {canCreateBooking && r.nextAvailableSlot ? (
          <Button type="button" variant={r.state === "available" ? "brand" : "outline"} size="sm"
            className="h-7 w-full gap-1 whitespace-nowrap px-2 text-[11px] font-semibold"
            onClick={() => onBookResource(r.id, r.nextAvailableSlot?.start, r.nextAvailableSlot?.end)}>
            {orientation !== "none" ? <CalendarPlusIcon className="size-3 shrink-0" aria-hidden /> : null}
            {r.state === "available" ? t("pitches.bookNow") : t("pitches.bookNext")}
          </Button>
        ) : (
          <Button type="button" variant="outline" size="sm" className="h-7 w-full whitespace-nowrap px-2 text-[11px]" onClick={() => onSelect(r.id)}>
            {t("pitches.inspect")}
          </Button>
        )}
      </div>
    </article>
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

/**
 * Live Pitch Status laid out like the venue seen from above (owner-confirmed, 2026-11-30): the dome's three indoor
 * pitches side by side across the top (each splits into 3 mini pitches; all three together are the Full Dome), and below it Outdoor 1 — the party
 * area building — Outdoor 2. Availability always comes from the booking engine; this view only reads it.
 */
export function LivePitchStatus({ resources, academies, locale, selectedResourceId, canCreateBooking, onBookResource, onSelectCalendarResource }: LivePitchStatusProps) {
  const t = useTranslations("executive");
  const now = useNow();
  const [big, setBig] = useState(false);
  const [nine, setNine] = useState(false);
  const indoor = resources.filter((r) => kindOf(r) === "indoor").slice(0, 3);
  const fullDome = resources.find((r) => kindOf(r) === "fullDome") ?? null;
  const minisOf = (pitchId: string) => resources.filter((m) => kindOf(m) === "mini" && m.parentId === pitchId)
    .sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
  const hasMinis = resources.some((m) => kindOf(m) === "mini");
  const outdoor = resources.filter((r) => kindOf(r) === "outdoor").sort((a, b) => a.nameEn.localeCompare(b.nameEn, "en", { numeric: true }));
  const others = resources.filter((r) => kindOf(r) === "party" || kindOf(r) === "other");
  const all = [...indoor, ...outdoor, ...others];
  const [selId, setSelId] = useState<string>(selectedResourceId ?? "");
  const selected = resources.find((r) => r.id === selId) ?? null;
  const timeFmt = (iso: string) => formatDateTime(new Date(iso), locale, undefined, { timeStyle: "short" });
  // Selecting a pitch shows its details here; the calendar is only filtered by "Open in Calendar".
  const select = (id: string) => setSelId((cur) => (cur === id ? "" : id));
  const cardProps = { locale, academies, now, canCreateBooking, big, onSelect: select, onBookResource };

  // ------------------------------------------------------------------ insights
  const pitches = [...indoor, ...outdoor];
  const freeNow = pitches.filter((r) => r.state === "available").length;
  const fullDomeInUse = Boolean(fullDome?.currentBooking && fullDome.currentBooking.sourceResourceCode === fullDome.code);
  const fullDomeSelected = Boolean(fullDome && selId === fullDome.id);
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
  const party = others[0] ?? null;
  const extra = others.slice(1);

  return (
    <Panel aria-labelledby="live-pitches-heading" data-tour="pitch-status" className="grid min-w-0 shrink-0 gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="live-pitches-heading" className="text-[15px] font-semibold tracking-tight">{t("pitches.title")}</h2>
        <Button type="button" variant="outline" size="sm" className="h-7 gap-1 whitespace-nowrap px-2 text-[11px]" onClick={() => setBig((v) => !v)} aria-expanded={big}>
          {big ? <Minimize2Icon className="size-3" aria-hidden /> : <ExpandIcon className="size-3" aria-hidden />}
          {big ? t("map.hideMap") : t("map.showMap")}
        </Button>
      </div>

      {/* Live insights */}
      <ul className="flex flex-wrap gap-1.5 text-[11px]" aria-label={t("smart.label")}>
        <li className="inline-flex items-center gap-1 rounded-full border bg-surface px-2 py-0.5"><SparklesIcon className="size-3 text-brand" aria-hidden />{t("smart.freeNow", { free: freeNow, total: pitches.length })}</li>
        {endingSoon ? <li className="inline-flex items-center gap-1 rounded-full border border-status-hold/50 bg-status-hold/10 px-2 py-0.5"><ClockIcon className="size-3" aria-hidden />
          {t("smart.endingSoon", { name: name(endingSoon), mins: Math.max(1, Math.round((Date.parse(endingSoon.currentBooking!.end) - now) / 60_000)) })}</li> : null}
        {nextArrival ? <li className="inline-flex items-center gap-1 rounded-full border bg-surface px-2 py-0.5"><CalendarPlusIcon className="size-3 text-brand" aria-hidden />
          {t("smart.nextArrival", { name: name(nextArrival.r), time: timeFmt(nextArrival.r.nextScheduledBooking!.start) })}</li> : null}
      </ul>

      {/* Expanded only: the dome's 3-pitch / 9-pitch split view */}
      {big && indoor.length && hasMinis ? (
        <div className="grid gap-1.5 rounded-control border bg-surface p-2 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold"><Grid3x3Icon className="size-3.5 text-brand" aria-hidden />{t("map.domeLayout")}</span>
            <div role="radiogroup" aria-label={t("map.domeLayout")} className="inline-flex rounded-control border p-0.5">
              {([false, true] as const).map((v) => (
                <button key={String(v)} type="button" role="radio" aria-checked={nine === v} onClick={() => setNine(v)}
                  className={cn("rounded px-2 py-0.5 font-medium", nine === v ? "bg-brand text-brand-foreground" : "text-muted-foreground hover:text-foreground")}>
                  {v ? t("map.ninePitches", { n: indoor.reduce((acc, p) => acc + minisOf(p.id).length, 0) }) : t("map.threePitches", { n: indoor.length })}
                </button>
              ))}
            </div>
          </div>
          {nine ? <p className="text-muted-foreground">{t("map.splitNote")}</p> : null}
        </div>
      ) : null}

      {/* Indoor dome — three pitches side by side (top of the site) */}
      <section aria-label={t("map.indoorDome")}
        className={cn("grid gap-2 rounded-panel transition-colors", (fullDomeSelected || fullDomeInUse) && "border p-2",
          fullDomeInUse ? "border-status-booked/70 bg-status-booked/[0.06]" : fullDomeSelected && "border-brand/75 bg-brand/[0.06]")}>
        <div className="grid gap-2.5 sm:grid-cols-3">
          {indoor.map((r, i) => (
            <PitchCard key={r.id} r={r} {...cardProps} selected={selId === r.id || fullDomeSelected} orientation="portrait" tour={`pitch-card-${i + 1}`}
              minis={big && nine ? minisOf(r.id) : undefined} selId={selId} />
          ))}
        </div>
        {fullDome ? (
          <button type="button" onClick={() => select(fullDome.id)} aria-pressed={fullDomeSelected}
            className={cn("flex min-w-0 items-center justify-between gap-2 rounded-control border bg-surface px-3 py-2 text-start transition-colors hover:border-brand/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand",
              fullDomeSelected ? "border-brand bg-brand/10" : STATE_META[fullDome.state].border)}>
            <span className="flex min-w-0 items-center gap-2">
              <Building2Icon className="size-3.5 shrink-0 text-brand" aria-hidden />
              <span className="grid min-w-0 gap-0.5">
                <span className="text-xs font-semibold leading-none text-foreground">{t("map.fullDomeMode")}</span>
                <span className="truncate text-[11px] text-muted-foreground">{fullDomeText}</span>
              </span>
            </span>
            <span className={cn("size-2 shrink-0 rounded-full", STATE_META[fullDome.state].dot)} aria-label={t(`pitches.states.${fullDome.state}`)} />
          </button>
        ) : null}
      </section>

      {/* Below the dome: Outdoor 1 — party area — Outdoor 2 (as on the site) */}
      {outdoor.length || party ? (
        <section data-tour="secondary-facilities" aria-label={t("map.outdoor")}
          className={cn("grid gap-2.5", outdoor.length >= 2 && party ? "sm:grid-cols-[minmax(0,1fr)_minmax(0,0.78fr)_minmax(0,1fr)]" : "sm:grid-cols-2")}>
          {outdoor[0] ? <PitchCard r={outdoor[0]} {...cardProps} selected={selId === outdoor[0].id} orientation="landscape" /> : null}
          {party ? <PitchCard r={party} {...cardProps} selected={selId === party.id} orientation="none" /> : null}
          {outdoor.slice(1).map((r) => <PitchCard key={r.id} r={r} {...cardProps} selected={selId === r.id} orientation="landscape" />)}
        </section>
      ) : null}
      {extra.length ? (
        <div className="grid gap-2.5 sm:grid-cols-3">
          {extra.map((r) => <PitchCard key={r.id} r={r} {...cardProps} selected={selId === r.id} orientation="none" />)}
        </div>
      ) : null}

      {/* Selected facility: details + actions */}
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
