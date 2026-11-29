"use client";

import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon, RefreshCwIcon, XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Dialog as D } from "radix-ui";
import { useEffect, useMemo, useRef, useState, useTransition, type FormEvent } from "react";
import { shortFacilityLabel } from "@/components/dashboard/executive/labels";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Alert, Badge, Field, Input, PageHeader, Panel, Select, type StatusTone } from "@/components/ui/primitives";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { addDays, businessDayRange, formatDateTime, type BusinessDate } from "@/lib/dates";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  blockingBookingAt,
  durationOptions,
  errorKey,
  offsetMinutes,
  occupiesTime,
  ownBookingAt,
  rowMinutes,
  rowPosition,
  timeRows,
} from "@/modules/bookings/calendar";
import type { BookingDto } from "@/modules/bookings/server/service";
import type { CalendarData, CalendarResourceRow, CalendarSlotRow } from "@/modules/bookings/server/calendar";

const ROW_PX = 44;
const HEADER_PX = 52;
const CREATE_KINDS = ["customer", "academy", "game", "event", "internal"] as const;

/** Booking block colours by kind (status tokens from globals.css; same palette as the overview preview). */
const KIND_STYLE: Record<string, string> = {
  customer: "border-status-private/60 bg-status-private/15",
  external_channel: "border-status-private/60 bg-status-private/15",
  academy: "border-status-game/60 bg-status-game/15",
  game: "border-status-training/70 bg-status-training/20",
  event: "border-status-event/60 bg-status-event/15",
  internal: "border-border bg-muted",
  maintenance: "border-status-maintenance/60 bg-muted text-muted-foreground",
};
const HOLD_STYLE = "border-dashed border-status-hold bg-status-hold/15";

const LEGEND: [string, string][] = [
  ["available", "bg-status-available"],
  ["customer", "bg-status-private"],
  ["academy", "bg-status-game"],
  ["game", "bg-status-training"],
  ["event", "bg-status-event"],
  ["hold", "bg-status-hold"],
  ["maintenance", "bg-status-maintenance"],
  ["blocked", "bg-status-booked"],
  ["closed", "bg-muted-foreground/40"],
];

const STATUS_TONE: Record<string, StatusTone> = {
  confirmed: "success",
  checked_in: "info",
  completed: "neutral",
  held: "warning",
  pending_payment: "warning",
  no_show: "danger",
  cancelled: "neutral",
  expired: "neutral",
};

interface Props {
  locale: "en" | "ar";
  data: CalendarData;
  today: BusinessDate;
  resourceFilter: string;
  statusFilter: string;
  permissions: { create: boolean; modify: boolean; cancel: boolean };
}

interface Draft {
  resource: CalendarResourceRow;
  slots: CalendarSlotRow[];
  start: string;
  idempotencyKey: string;
}

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}) {
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    if (res.ok) return { ok: true as const };
    const p = (await res.json().catch(() => null)) as { code?: string } | null;
    return { ok: false as const, code: p?.code };
  } catch {
    return { ok: false as const, code: undefined };
  }
}

export function BookingCalendar({ locale, data, today, resourceFilter, statusFilter, permissions }: Props) {
  const t = useTranslations("calendar");
  const tf = useTranslations("facilities");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Server render time seeds the clock (no hydration mismatch); the interval moves it forward.
  const [tick, setTick] = useState(0);
  const now = Math.max(tick, Date.parse(data.generatedAt));
  const [selected, setSelected] = useState<BookingDto | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const label = (r: { nameEn: string; nameAr: string }) => shortFacilityLabel(r.nameEn, r.nameAr, locale);
  const time = (v: number | string) => formatDateTime(new Date(v), locale, undefined, { timeStyle: "short" });
  const fmtMoney = (p: { amountMinor: string; currency: string }) =>
    isCurrencyCode(p.currency) ? formatMoney(money(BigInt(p.amountMinor), p.currency), locale) : `${p.amountMinor} ${p.currency}`;

  const resourcesById = useMemo(() => new Map(data.resources.map((r) => [r.id, r])), [data.resources]);
  const columns = useMemo(
    () =>
      data.columns.flatMap((c) => {
        const resource = resourcesById.get(c.resourceId);
        return resource ? [{ ...c, resource, dayStart: businessDayRange(c.date).start.getTime() }] : [];
      }),
    [data.columns, resourcesById],
  );
  const step = rowMinutes(columns.map((c) => c.resource));
  const rows = useMemo(() => timeRows(columns, step), [columns, step]);
  const allDemo = data.resources.length > 0 && data.resources.every((r) => r.isDemo);
  const weekResourceId = data.view === "week" ? columns[0]?.resourceId : undefined;

  // Keep the clock moving; refresh server data every minute unless a dialog is open (D-046).
  const dialogOpen = Boolean(selected || draft);
  useEffect(() => {
    const id = setInterval(() => {
      setTick(Date.now());
      if (!dialogOpen) router.refresh();
    }, 60_000);
    return () => clearInterval(id);
  }, [dialogOpen, router]);

  // Scroll the current time into view when opening today.
  const nowRow = columns[0] ? rowPosition(rows, step, offsetMinutes(columns[0].dayStart, now)) : null;
  const nowRowIndex = nowRow?.index;
  useEffect(() => {
    if (scrollRef.current && nowRowIndex != null) scrollRef.current.scrollTop = Math.max(0, (nowRowIndex - 2) * ROW_PX);
  }, [data.date, data.view, nowRowIndex == null]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (patch: Partial<{ date: string; view: string; resource: string; status: string }>) => {
    const next = { date: data.date, view: data.view, resource: resourceFilter, status: statusFilter, ...patch };
    const qs = new URLSearchParams();
    if (next.date !== today) qs.set("date", next.date);
    if (next.view !== "day") qs.set("view", next.view);
    if (next.resource !== "all") qs.set("resource", next.resource);
    if (next.status !== "all") qs.set("status", next.status);
    const q = qs.toString();
    startTransition(() => router.push(`/${locale}/app/calendar${q ? `?${q}` : ""}`, { scroll: false }));
  };
  const refresh = () => startTransition(() => router.refresh());
  const mutated = () => {
    setSelected(null);
    setDraft(null);
    refresh();
  };

  const statusMatches = (b: BookingDto) =>
    statusFilter === "all" || b.status === statusFilter;

  const openSlot = (resource: CalendarResourceRow, slots: CalendarSlotRow[], slot: CalendarSlotRow) => {
    if (slot.status !== "available" || !permissions.create) return;
    setDraft({ resource, slots, start: slot.start, idempotencyKey: crypto.randomUUID() });
  };

  const gridCols = `72px repeat(${Math.max(columns.length, 1)}, minmax(9.5rem, 1fr))`;
  const gridRows = `${HEADER_PX}px repeat(${rows.length}, ${ROW_PX}px)`;
  const step0 = rows[0] ?? 0;
  const rowOf = (dayStart: number, iso: string) => (offsetMinutes(dayStart, iso) - step0) / step;

  return (
    <div className="grid w-full min-w-0 gap-4" data-tour="calendar-page">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="tabular-nums" aria-live="polite">
              {t("updated", { time: time(data.generatedAt) })}
            </span>
            <Button type="button" variant="outline" size="sm" onClick={refresh} disabled={pending} aria-label={t("refresh")}>
              <RefreshCwIcon className={cn(pending && "animate-spin")} aria-hidden />
              <span className="max-sm:sr-only">{t("refresh")}</span>
            </Button>
          </div>
        }
      />

      {allDemo ? (
        <Alert tone="warning">
          <strong className="block font-medium">{tf("unconfirmedTitle")}</strong>
          {tf("unconfirmedBody")}
        </Alert>
      ) : null}

      <Panel className="flex min-w-0 flex-col gap-3 p-3 sm:p-4">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2" data-tour="calendar-toolbar">
          <Button type="button" variant="outline" size="sm" onClick={() => go({ date: today })} disabled={data.date === today && data.view === "day"}>
            {t("today")}
          </Button>
          <div className="inline-flex h-8 items-center rounded-control border bg-surface">
            <button
              type="button"
              aria-label={data.view === "week" ? t("prevWeek") : t("prevDay")}
              onClick={() => go({ date: addDays(data.date, data.view === "week" ? -7 : -1) })}
              className="inline-flex h-full w-8 items-center justify-center rounded-s-control hover:bg-muted focus-visible:outline-2"
            >
              <ChevronLeftIcon className="size-4 rtl:rotate-180" aria-hidden />
            </button>
            <input
              type="date"
              dir="ltr"
              aria-label={t("selectDate")}
              value={data.date}
              onChange={(e) => e.target.value && go({ date: e.target.value })}
              className="h-full w-[8.5rem] bg-transparent px-2 font-mono text-xs tabular-nums outline-none"
            />
            <button
              type="button"
              aria-label={data.view === "week" ? t("nextWeek") : t("nextDay")}
              onClick={() => go({ date: addDays(data.date, data.view === "week" ? 7 : 1) })}
              className="inline-flex h-full w-8 items-center justify-center rounded-e-control hover:bg-muted focus-visible:outline-2"
            >
              <ChevronRightIcon className="size-4 rtl:rotate-180" aria-hidden />
            </button>
          </div>
          <SegmentedControl
            ariaLabel={t("viewMode")}
            value={data.view}
            onChange={(v) => go({ view: v })}
            options={[
              { value: "day", label: t("day") },
              { value: "week", label: t("week") },
            ]}
          />
          <div className="ms-auto flex flex-wrap items-center gap-2">
            <Select
              aria-label={t("filterFacility")}
              data-tour="calendar-facility-filter"
              value={data.view === "week" ? (weekResourceId ?? "") : resourceFilter}
              onChange={(e) => go({ resource: e.target.value })}
              className="h-8 w-44 text-xs"
            >
              {data.view === "day" ? <option value="all">{t("allFacilities")}</option> : null}
              {data.resources
                .filter((r) => r.status === "active")
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {label(r)}
                  </option>
                ))}
            </Select>
            <Select
              aria-label={t("filterStatus")}
              value={statusFilter}
              onChange={(e) => go({ status: e.target.value })}
              className="h-8 w-40 text-xs"
            >
              {["all", "confirmed", "held", "checked_in", "completed", "no_show"].map((s) => (
                <option key={s} value={s}>
                  {s === "all" ? t("allStatuses") : t(`statuses.${s}`)}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {/* Legend */}
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground" aria-label={t("legendLabel")}>
          {LEGEND.map(([k, dot]) => (
            <li key={k} className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className={cn("size-2.5 rounded-full", dot)} aria-hidden />
              {t(`legend.${k}`)}
            </li>
          ))}
          <li className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="h-0.5 w-3 bg-danger" aria-hidden />
            {t("legend.now")}
          </li>
        </ul>

        {/* Grid: time rows × facility (day) or date (week) columns */}
        {columns.length === 0 || rows.length === 0 ? (
          <div className="rounded-control border bg-surface p-10 text-center text-sm text-muted-foreground">
            {data.resources.length === 0 ? t("noResources") : t("closedAllDay")}
          </div>
        ) : (
          <div
            ref={scrollRef}
            data-tour="calendar-grid"
            aria-busy={pending}
            className={cn(
              "alwasl-scroll relative max-h-[calc(100dvh-16rem)] min-h-[26rem] overflow-auto rounded-control border transition-opacity",
              pending && "opacity-70",
            )}
          >
            {/* Tracks are minmax(9.5rem, 1fr): fill the panel on desktop, overflow into this scroll box only on narrow screens. */}
            <div className="grid" style={{ gridTemplateColumns: gridCols, gridTemplateRows: gridRows }}>
              {/* Corner + column headers (sticky) */}
              <div className="sticky top-0 start-0 z-30 border-e border-b bg-surface" style={{ gridRow: 1, gridColumn: 1 }} />
              {columns.map((c, ci) => (
                <div
                  key={`h-${c.key}`}
                  className={cn(
                    "sticky top-0 z-20 flex min-w-0 flex-col justify-center border-e border-b bg-surface px-2 text-center last:border-e-0",
                    data.view === "week" && c.date === today && "bg-brand/15",
                  )}
                  style={{ gridRow: 1, gridColumn: ci + 2 }}
                  title={data.view === "day" ? `${locale === "ar" ? c.resource.nameAr : c.resource.nameEn} (${c.resource.code})` : undefined}
                >
                  {data.view === "day" ? (
                    <>
                      <span className="truncate text-[13px] font-semibold">{label(c.resource)}</span>
                      <span className="truncate text-[11px] text-muted-foreground" dir="ltr">
                        {c.resource.code} · {t("slotLength", { minutes: c.resource.slotMinutes })}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="truncate text-[13px] font-semibold">
                        {formatDateTime(new Date(c.dayStart + 12 * 3_600_000), locale, undefined, { weekday: "short" })}
                      </span>
                      <span className="truncate text-[11px] text-muted-foreground">
                        {formatDateTime(new Date(c.dayStart + 12 * 3_600_000), locale, undefined, { day: "numeric", month: "short" })}
                      </span>
                    </>
                  )}
                </div>
              ))}

              {/* Time labels (sticky start column) */}
              {rows.map((off, ri) => (
                <div
                  key={`t-${off}`}
                  dir="ltr"
                  className="sticky start-0 z-10 border-e border-b border-border/60 bg-surface px-2 pt-1 text-end font-mono text-[11px] tabular-nums text-muted-foreground"
                  style={{ gridRow: ri + 2, gridColumn: 1 }}
                >
                  {time(columns[0]!.dayStart + off * 60_000)}
                </div>
              ))}

              {columns.map((c, ci) => {
                const col = ci + 2;
                const span = c.resource.slotMinutes / step;
                const windowStart = c.dayStart + step0 * 60_000;
                const windowEnd = c.dayStart + (step0 + rows.length * step) * 60_000;
                const own = data.bookings.filter(
                  (b) => b.resource.id === c.resourceId && occupiesTime(b, now) && Date.parse(b.start) < windowEnd && Date.parse(b.end) > windowStart,
                );
                const marker = rowPosition(rows, step, offsetMinutes(c.dayStart, now));
                return [
                  <div key={`bg-${c.key}`} aria-hidden className="bg-muted/30" style={{ gridColumn: col, gridRow: `2 / ${rows.length + 2}` }} />,
                  ...c.slots.map((s) => {
                    const r0 = rowOf(c.dayStart, s.start);
                    if (r0 < 0 || ownBookingAt(c.resource, s.start, s.end, own, now)) return null;
                    const blocker = s.status === "booked" ? blockingBookingAt(c.resource, s.start, s.end, data.bookings, resourcesById, now) : null;
                    const placement = { gridColumn: col, gridRow: `${r0 + 2} / span ${span}` };
                    const range = `${time(s.start)}–${time(s.end)}`;
                    if (s.status === "available") {
                      const canBook = permissions.create;
                      return (
                        <button
                          key={s.start}
                          type="button"
                          onClick={() => openSlot(c.resource, c.slots, s)}
                          disabled={!canBook}
                          aria-label={`${label(c.resource)}, ${range}, ${t("legend.available")}${s.price ? `, ${fmtMoney(s.price)}` : ""}${canBook ? `. ${t("createAction")}` : ""}`}
                          className="group relative m-px flex items-center justify-between gap-1 rounded-[5px] border border-status-available/30 bg-status-available/8 px-2 text-[11px] text-status-available transition-colors hover:bg-status-available/20 focus-visible:z-20 focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-default disabled:hover:bg-status-available/8"
                          style={placement}
                        >
                          <span className="truncate font-mono tabular-nums" dir="ltr">
                            {s.price ? fmtMoney(s.price) : t("noPriceShort")}
                          </span>
                          {canBook ? <PlusIcon className="size-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden /> : null}
                        </button>
                      );
                    }
                    if (blocker) {
                      const by = resourcesById.get(blocker.resource.id);
                      return (
                        <button
                          key={s.start}
                          type="button"
                          onClick={() => setSelected(blocker)}
                          aria-label={`${label(c.resource)}, ${range}, ${t("blockedBy", { facility: by ? label(by) : blocker.resource.code })}`}
                          className="m-px flex items-center overflow-hidden rounded-[5px] border border-status-booked/30 bg-status-booked/10 px-2 text-[11px] text-muted-foreground [background-image:repeating-linear-gradient(135deg,transparent_0_6px,rgb(127_127_127/0.12)_6px_8px)] hover:border-status-booked/60 focus-visible:z-20 focus-visible:outline-2 focus-visible:outline-brand"
                          style={placement}
                        >
                          <span className="truncate">{t("blockedBy", { facility: by ? label(by) : blocker.resource.code })}</span>
                        </button>
                      );
                    }
                    return (
                      <div
                        key={s.start}
                        role="img"
                        aria-label={`${label(c.resource)}, ${range}, ${t(`slotStates.${s.status}`)}`}
                        className={cn(
                          "m-px flex items-center overflow-hidden rounded-[5px] border px-2 text-[11px]",
                          s.status === "closed" &&
                            "border-border bg-muted text-muted-foreground [background-image:repeating-linear-gradient(45deg,transparent_0_5px,rgb(127_127_127/0.15)_5px_7px)]",
                          s.status === "past" && "border-transparent bg-muted/40 text-muted-foreground/70",
                          (s.status === "unavailable" || s.status === "booked") && "border-border bg-muted/70 text-muted-foreground",
                        )}
                        style={placement}
                      >
                        {s.status === "past" ? null : <span className="truncate">{t(`slotStates.${s.status}`)}</span>}
                      </div>
                    );
                  }),
                  ...own.map((b) => {
                    const from = Math.max(0, Math.floor(rowOf(c.dayStart, b.start)));
                    const to = Math.min(rows.length, Math.ceil(rowOf(c.dayStart, b.end)));
                    if (to <= from) return null;
                    const held = b.status === "held" || b.status === "pending_payment";
                    const dim = !statusMatches(b);
                    const who = b.kind === "maintenance" ? t("kinds.maintenance") : (b.contactName ?? b.reference);
                    return (
                      <button
                        key={`b-${b.id}-${c.key}`}
                        type="button"
                        onClick={() => setSelected(b)}
                        aria-label={`${who}, ${label(b.resource)}, ${time(b.start)}–${time(b.end)}, ${t(`statuses.${b.status}`)}`}
                        className={cn(
                          "z-[5] m-0.5 flex min-w-0 flex-col items-start justify-start gap-0.5 overflow-hidden rounded-md border-2 px-2 py-1 text-start text-foreground shadow-sm transition-[opacity,border-color] hover:border-brand focus-visible:z-20 focus-visible:outline-2 focus-visible:outline-brand",
                          held ? HOLD_STYLE : (KIND_STYLE[b.kind] ?? KIND_STYLE.customer),
                          dim && "opacity-30",
                        )}
                        style={{ gridColumn: col, gridRow: `${from + 2} / ${to + 2}` }}
                      >
                        <span className="flex w-full min-w-0 items-center gap-1 text-[12px] font-semibold leading-tight">
                          {b.status === "checked_in" ? <CheckIcon className="size-3.5 shrink-0 text-info" aria-hidden /> : null}
                          <span className="truncate">{who}</span>
                        </span>
                        <span className="w-full truncate text-[11px] leading-tight text-muted-foreground" dir="ltr">
                          {time(b.start)}–{time(b.end)}
                          {held && b.holdExpiresAt ? ` · ${t("holdUntil", { time: time(b.holdExpiresAt) })}` : ""}
                        </span>
                      </button>
                    );
                  }),
                  marker ? (
                    <div
                      key={`now-${c.key}`}
                      aria-hidden
                      className="pointer-events-none relative z-[8] h-0 border-t-2 border-danger"
                      style={{ gridColumn: col, gridRow: marker.index + 2, marginTop: `${marker.fraction * ROW_PX}px` }}
                    >
                      {ci === 0 ? <span className="absolute -top-[5px] -start-[5px] size-2 rounded-full bg-danger" /> : null}
                    </div>
                  ) : null,
                ];
              })}
            </div>
          </div>
        )}
      </Panel>

      <BookingDrawer
        booking={selected}
        locale={locale}
        permissions={permissions}
        now={now}
        onClose={() => setSelected(null)}
        onMutated={mutated}
        fmtMoney={fmtMoney}
      />
      <CreateBookingDialog draft={draft} locale={locale} onClose={() => setDraft(null)} onCreated={mutated} />
    </div>
  );
}

function BookingDrawer({
  booking,
  locale,
  permissions,
  now,
  onClose,
  onMutated,
  fmtMoney,
}: {
  booking: BookingDto | null;
  locale: "en" | "ar";
  permissions: Props["permissions"];
  now: number;
  onClose: () => void;
  onMutated: () => void;
  fmtMoney: (p: { amountMinor: string; currency: string }) => string;
}) {
  const t = useTranslations("calendar");
  const tc = useTranslations("common");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");

  const dt = (iso: string) => formatDateTime(new Date(iso), locale, undefined, { dateStyle: "medium", timeStyle: "short" });
  const tm = (iso: string) => formatDateTime(new Date(iso), locale, undefined, { timeStyle: "short" });

  const close = () => {
    setError(null);
    setCancelling(false);
    setReason("");
    onClose();
  };

  const transition = async (to: "confirmed" | "checked_in" | "cancelled") => {
    if (!booking) return;
    setBusy(true);
    setError(null);
    const r = await postJson(`/api/v1/bookings/${encodeURIComponent(booking.id)}/transition`, {
      to,
      ...(to === "cancelled" ? { reason: reason.trim() } : {}),
    });
    setBusy(false);
    if (!r.ok) return setError(t(`errors.${errorKey(r.code)}`));
    setCancelling(false);
    setReason("");
    onMutated();
  };

  const live = booking ? occupiesTime(booking, now) : false;
  const held = booking?.status === "held" || booking?.status === "pending_payment";
  const isBlock = booking?.kind === "maintenance";

  return (
    <D.Root open={Boolean(booking)} onOpenChange={(o) => !o && close()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-[var(--z-drawer)] bg-black/50" />
        <D.Content
          className="fixed inset-y-0 end-0 z-[var(--z-drawer)] flex w-full max-w-md flex-col gap-4 overflow-y-auto border-s bg-popover p-5 shadow-2xl"
          data-tour="calendar-drawer"
        >
          {booking ? (
            <>
              <div className="flex items-start justify-between gap-3 border-b pb-3">
                <div className="grid min-w-0 gap-1">
                  <span className="font-mono text-xs text-muted-foreground" dir="ltr">
                    {booking.reference}
                  </span>
                  <D.Title className="truncate text-lg font-semibold">
                    {isBlock ? t("kinds.maintenance") : (booking.contactName ?? t("walkIn"))}
                  </D.Title>
                  <D.Description className="sr-only">{t("drawerTitle")}</D.Description>
                </div>
                <D.Close className="rounded-control p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={tc("close")}>
                  <XIcon className="size-4" aria-hidden />
                </D.Close>
              </div>

              {error ? <Alert tone="danger">{error}</Alert> : null}

              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 text-sm">
                <dt className="text-muted-foreground">{t("fields.facility")}</dt>
                <dd className="font-medium">{locale === "ar" ? booking.resource.nameAr : booking.resource.nameEn}</dd>
                <dt className="text-muted-foreground">{t("fields.when")}</dt>
                <dd dir="ltr" className="text-start">
                  {dt(booking.start)} – {tm(booking.end)}
                </dd>
                <dt className="text-muted-foreground">{t("fields.duration")}</dt>
                <dd className="tabular-nums">
                  {t("minutes", { minutes: Math.round((Date.parse(booking.end) - Date.parse(booking.start)) / 60_000) })}
                </dd>
                <dt className="text-muted-foreground">{t("fields.status")}</dt>
                <dd>
                  <Badge dot tone={STATUS_TONE[booking.status] ?? "neutral"}>
                    {held && !live ? t("statuses.expired") : t(`statuses.${booking.status}`)}
                  </Badge>
                </dd>
                {held && booking.holdExpiresAt ? (
                  <>
                    <dt className="text-muted-foreground">{t("fields.holdExpires")}</dt>
                    <dd dir="ltr" className="text-start tabular-nums">{tm(booking.holdExpiresAt)}</dd>
                  </>
                ) : null}
                <dt className="text-muted-foreground">{t("fields.kind")}</dt>
                <dd>{t(`kinds.${booking.kind}`)}</dd>
                <dt className="text-muted-foreground">{t("fields.channel")}</dt>
                <dd>{t(`channels.${booking.channel}`)}</dd>
                {!isBlock ? (
                  <>
                    <dt className="text-muted-foreground">{t("fields.value")}</dt>
                    <dd className="font-mono font-semibold tabular-nums" dir="ltr">
                      <span className="block text-start">{fmtMoney(booking.price)}</span>
                    </dd>
                    <dt className="text-muted-foreground">{t("fields.payment")}</dt>
                    <dd className="text-muted-foreground">{t("paymentPhase")}</dd>
                  </>
                ) : null}
                {booking.contactPhone ? (
                  <>
                    <dt className="text-muted-foreground">{t("fields.phone")}</dt>
                    <dd dir="ltr" className="text-start">{booking.contactPhone}</dd>
                  </>
                ) : null}
                {booking.isDemo ? (
                  <>
                    <dt className="text-muted-foreground">{t("fields.data")}</dt>
                    <dd>
                      <Badge tone="warning">{t("demo")}</Badge>
                    </dd>
                  </>
                ) : null}
              </dl>

              {cancelling ? (
                <form
                  className="grid gap-3 rounded-control border p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void transition("cancelled");
                  }}
                >
                  <Field label={t("cancelReason")} htmlFor="cal-cancel-reason">
                    <Input id="cal-cancel-reason" value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={500} required autoFocus />
                  </Field>
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setCancelling(false)}>
                      {t("keepBooking")}
                    </Button>
                    <Button type="submit" variant="danger" size="sm" disabled={busy || reason.trim().length < 3}>
                      {t("confirmCancel")}
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="mt-auto flex flex-wrap gap-2 border-t pt-4">
                  {permissions.create && held && live ? (
                    <Button type="button" variant="brand" size="sm" disabled={busy} onClick={() => transition("confirmed")}>
                      {t("confirm")}
                    </Button>
                  ) : null}
                  {/* Engine rule (migration 0800): check-in opens 30 minutes before the start. */}
                  {permissions.modify && booking.status === "confirmed" && !isBlock && now >= Date.parse(booking.start) - 30 * 60_000 ? (
                    <Button type="button" variant="brand" size="sm" disabled={busy} onClick={() => transition("checked_in")}>
                      {t("checkIn")}
                    </Button>
                  ) : null}
                  {permissions.cancel && live && ["held", "pending_payment", "confirmed"].includes(booking.status) ? (
                    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setCancelling(true)}>
                      {isBlock ? t("removeBlock") : t("cancel")}
                    </Button>
                  ) : null}
                </div>
              )}
            </>
          ) : null}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

function CreateBookingDialog({
  draft,
  locale,
  onClose,
  onCreated,
}: {
  draft: Draft | null;
  locale: "en" | "ar";
  onClose: () => void;
  onCreated: () => void;
}) {
  const t = useTranslations("calendar");
  const tc = useTranslations("common");
  const [kind, setKind] = useState<(typeof CREATE_KINDS)[number]>("customer");
  const [minutes, setMinutes] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [hold, setHold] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options = useMemo(() => (draft ? durationOptions(draft.resource, draft.start, draft.slots) : []), [draft]);
  const chosen = minutes != null && options.includes(minutes) ? minutes : (options[0] ?? null);
  const tm = (ms: number) => formatDateTime(new Date(ms), locale, undefined, { timeStyle: "short" });

  const reset = () => {
    setKind("customer");
    setMinutes(null);
    setName("");
    setPhone("");
    setNotes("");
    setHold(false);
    setError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft || chosen == null) return;
    setBusy(true);
    setError(null);
    const start = Date.parse(draft.start);
    const r = await postJson(
      "/api/v1/bookings",
      {
        resourceId: draft.resource.id,
        start: draft.start,
        end: new Date(start + chosen * 60_000).toISOString(),
        kind,
        channel: "reception",
        ...(hold ? { holdMinutes: 15 } : {}),
        ...(name.trim() ? { contactName: name.trim() } : {}),
        ...(phone.trim() ? { contactPhone: phone.trim() } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      },
      // Same key for every retry of this draft: a double-click or network retry cannot double-book.
      { "idempotency-key": draft.idempotencyKey },
    );
    setBusy(false);
    if (!r.ok) return setError(t(`errors.${errorKey(r.code)}`));
    reset();
    onCreated();
  };

  return (
    <Dialog
      open={Boolean(draft)}
      onOpenChange={(o) => {
        if (!o) {
          reset();
          onClose();
        }
      }}
    >
      <DialogContent title={t("createTitle")} closeLabel={tc("close")} data-tour="calendar-create">
        {draft ? (
          <form onSubmit={submit} className="grid gap-4">
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <div className="rounded-control border bg-surface px-3 py-2 text-sm">
              <div className="font-semibold">{shortFacilityLabel(draft.resource.nameEn, draft.resource.nameAr, locale)}</div>
              <div className="text-muted-foreground" dir="ltr">
                <span className="block text-start">
                  {formatDateTime(new Date(draft.start), locale, undefined, { dateStyle: "medium", timeStyle: "short" })}
                  {chosen != null ? ` – ${tm(Date.parse(draft.start) + chosen * 60_000)}` : ""}
                </span>
              </div>
            </div>

            {options.length === 0 ? (
              <Alert tone="warning">{t("noValidDuration", { minutes: draft.resource.minDurationMinutes })}</Alert>
            ) : (
              <Field label={t("fields.duration")} htmlFor="cal-duration">
                <Select id="cal-duration" value={chosen ?? ""} onChange={(e) => setMinutes(Number(e.target.value))}>
                  {options.map((m) => (
                    <option key={m} value={m}>
                      {t("minutes", { minutes: m })}
                    </option>
                  ))}
                </Select>
              </Field>
            )}

            <Field label={t("fields.kind")} htmlFor="cal-kind">
              <Select id="cal-kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
                {CREATE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`kinds.${k}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("fields.contactName")} htmlFor="cal-name">
              <Input id="cal-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" />
            </Field>
            <Field label={t("fields.phone")} htmlFor="cal-phone" hint={t("phoneHint")}>
              <Input
                id="cal-phone"
                type="tel"
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                pattern="^\+[1-9][0-9]{6,14}$"
                placeholder="+9715XXXXXXXX"
                autoComplete="off"
              />
            </Field>
            <Field label={t("fields.notes")} htmlFor="cal-notes">
              <Input id="cal-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={hold} onChange={(e) => setHold(e.target.checked)} className="size-4 accent-[var(--brand)]" />
              {t("holdOption")}
            </label>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => { reset(); onClose(); }}>
                {tc("close")}
              </Button>
              <Button type="submit" variant="brand" size="sm" disabled={busy || chosen == null}>
                <PlusIcon aria-hidden />
                {hold ? t("createHold") : t("createConfirm")}
              </Button>
            </div>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
