"use client";

import { layoutRoles } from "@/modules/facilities/layout-roles";
import {
  ArrowUpRightIcon,
  CalendarDaysIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  PlusIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMemo, useState, type FormEvent } from "react";
import { AcademyLogo } from "@/components/academies/academy-logo";
import { shortFacilityLabel } from "@/components/dashboard/executive/labels";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import {
  Alert,
  Badge,
  Field,
  Input,
  Panel,
  Select,
} from "@/components/ui/primitives";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { formatDateTime } from "@/lib/dates";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { AcademySummary } from "@/modules/academies/server/queries";
import type { BookingDto } from "@/modules/bookings/server/service";
import type {
  AvailabilitySlotDto,
  CalendarResourceDto,
  CalendarSnapshot,
} from "@/modules/dashboard/server/executive";

type CalendarTab = "pitches" | "games" | "events" | "academies";

const KIND_STYLE: Record<string, string> = {
  academy: "border-status-game/50 bg-status-game/15 text-foreground",
  private: "border-status-private/50 bg-status-private/15 text-foreground",
  game: "border-status-training/60 bg-status-training/20 text-foreground",
  tournament: "border-status-training/60 bg-status-training/20 text-foreground",
  event: "border-status-event/50 bg-status-event/15 text-foreground",
  maintenance: "border-status-maintenance/50 bg-muted text-muted-foreground",
};

const SLOT_STYLE: Record<AvailabilitySlotDto["status"], string> = {
  available:
    "border-status-available/35 bg-status-available/10 text-status-available hover:bg-status-available/20",
  booked: "border-status-booked/40 bg-status-booked/15 text-foreground",
  closed: "border-border/70 bg-muted/50 text-muted-foreground",
  past: "border-border/50 bg-muted/25 text-muted-foreground/65",
  unavailable: "border-border/60 bg-muted/40 text-muted-foreground/75",
};

function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + delta));
  return dt.toISOString().slice(0, 10);
}

function matchAcademy(
  contactName: string | null,
  academies: readonly AcademySummary[],
): AcademySummary | null {
  if (!contactName) return null;
  const norm = contactName.trim().toLowerCase();
  return academies.find((a) => norm.includes(a.nameEn.toLowerCase())) ?? null;
}

/** Order columns operationally: Pitch 1, Pitch 2, Pitch 3, Full Dome, Outdoor, Party Area. */
function resourceColumnOrder(r: CalendarResourceDto): number {
  const n = r.nameEn.toLowerCase();
  if (n.includes("pitch 1")) return 1;
  if (n.includes("pitch 2")) return 2;
  if (n.includes("pitch 3")) return 3;
  if (n.includes("full dome")) return 4;
  if (n.includes("outdoor")) return 5;
  if (n.includes("party")) return 6;
  return 10;
}

export interface CreateBookingDraft {
  resourceId: string;
  start: string;
  end: string;
}

export interface LiveBookingCalendarProps {
  locale: "en" | "ar";
  snapshot: CalendarSnapshot;
  today: string;
  academies: readonly AcademySummary[];
  canCreateBooking: boolean;
  canModifyBooking: boolean;
  canCancelBooking: boolean;
  selectedResourceFilter: string;
  onResourceFilterChange: (id: string) => void;
  onNavigateDate: (date: string, view: "day" | "week") => void;
  loading: boolean;
  createDraft: CreateBookingDraft | null;
  onOpenCreateDraft: (draft: CreateBookingDraft | null) => void;
  onBookingMutated: () => void;
}

/**
 * Compact Executive Live Booking Calendar:
 * - TIME AS ROWS (36px compact rows, ~9-10 visible inside internal vertical scroll)
 * - FACILITIES AS COLUMNS (Pitch 1 | Pitch 2 | Pitch 3 | Full Dome | Outdoor | Party Area)
 * - Backed strictly by the central booking engine availability & bookings API.
 */
export function LiveBookingCalendar({
  locale,
  snapshot,
  today,
  academies,
  canCreateBooking,
  canModifyBooking,
  canCancelBooking,
  selectedResourceFilter,
  onResourceFilterChange,
  onNavigateDate,
  loading,
  createDraft,
  onOpenCreateDraft,
  onBookingMutated,
}: LiveBookingCalendarProps) {
  const t = useTranslations("executive");
  const tc = useTranslations("common");
  const [tab, setTab] = useState<CalendarTab>("pitches");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [selectedBooking, setSelectedBooking] = useState<BookingDto | null>(
    null,
  );
  const [busyAction, setBusyAction] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [draftKind, setDraftKind] = useState<string>("customer");
  const [draftContactName, setDraftContactName] = useState<string>("");
  const [draftContactPhone, setDraftContactPhone] = useState<string>("");
  const [draftNotes, setDraftNotes] = useState<string>("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const timeFmt = (iso: string) =>
    formatDateTime(new Date(iso), locale, undefined, { timeStyle: "short" });
  const dtFmt = (iso: string) =>
    formatDateTime(new Date(iso), locale, undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  const moneyFmt = (amountMinor: string, currency: string) =>
    isCurrencyCode(currency)
      ? formatMoney(money(BigInt(amountMinor), currency), locale)
      : `${amountMinor} ${currency}`;

  const visibleResources = useMemo(() => {
    // Mini pitches (thirds of an indoor pitch) only get a column in "All facilities" when booked that day;
    // they can always be picked from the facility filter.
    const roles = layoutRoles(snapshot.resources);
    const bookedIds = new Set(snapshot.bookings.map((b) => b.resource.id));
    const base =
      selectedResourceFilter === "all"
        ? snapshot.resources.filter(
            (r) => roles.get(r.id)?.role !== "mini" || bookedIds.has(r.id),
          )
        : snapshot.resources.filter((r) => r.id === selectedResourceFilter);
    return [...base].sort(
      (a, b) =>
        resourceColumnOrder(a) - resourceColumnOrder(b) ||
        a.nameEn.localeCompare(b.nameEn, "en", { numeric: true }),
    );
  }, [snapshot.resources, snapshot.bookings, selectedResourceFilter]);

  const filteredBookings = useMemo(() => {
    return snapshot.bookings.filter((b) => {
      if (tab === "games" && b.kind !== "game" && b.kind !== "tournament")
        return false;
      if (tab === "events" && b.kind !== "event") return false;
      if (tab === "academies" && b.kind !== "academy") return false;
      if (statusFilter !== "all" && b.status !== statusFilter) return false;
      if (
        selectedResourceFilter !== "all" &&
        b.resource.id !== selectedResourceFilter
      )
        return false;
      return true;
    });
  }, [snapshot.bookings, tab, statusFilter, selectedResourceFilter]);

  // Unique sorted time rows across visible resources
  const timeRows = useMemo(() => {
    const map = new Map<string, { start: string; end: string }>();
    for (const r of visibleResources) {
      for (const s of snapshot.availabilityByResource[r.id] ?? []) {
        if (!map.has(s.start)) map.set(s.start, { start: s.start, end: s.end });
      }
    }
    return [...map.values()].sort(
      (a, b) => Date.parse(a.start) - Date.parse(b.start),
    );
  }, [visibleResources, snapshot.availabilityByResource]);

  const slotMapByResource = useMemo(() => {
    const outer = new Map<string, Map<string, AvailabilitySlotDto>>();
    for (const r of visibleResources) {
      outer.set(
        r.id,
        new Map(
          (snapshot.availabilityByResource[r.id] ?? []).map((s) => [
            s.start,
            s,
          ]),
        ),
      );
    }
    return outer;
  }, [visibleResources, snapshot.availabilityByResource]);

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!createDraft) return;
    setCreating(true);
    setCreateError(null);
    try {
      const idempotencyKey = `exec-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const res = await fetch("/api/v1/bookings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          resourceId: createDraft.resourceId,
          start: createDraft.start,
          end: createDraft.end,
          kind: draftKind,
          channel: "reception",
          contactName: draftContactName.trim() || undefined,
          contactPhone: draftContactPhone.trim() || undefined,
          notes: draftNotes.trim() || undefined,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        title?: string;
        detail?: string;
      } | null;
      if (!res.ok) {
        setCreateError(
          body?.detail ?? body?.title ?? t("calendar.createFailed"),
        );
        return;
      }
      setDraftContactName("");
      setDraftContactPhone("");
      setDraftNotes("");
      onOpenCreateDraft(null);
      onBookingMutated();
    } catch {
      setCreateError(t("calendar.createFailed"));
    } finally {
      setCreating(false);
    }
  };

  const handleTransition = async (
    bookingId: string,
    to: "confirmed" | "checked_in" | "cancelled",
  ) => {
    setBusyAction(true);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/v1/bookings/${encodeURIComponent(bookingId)}/transition`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to,
            reason: "Updated from Executive Dashboard",
          }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        title?: string;
        detail?: string;
      } | null;
      if (!res.ok) {
        setActionError(
          body?.detail ?? body?.title ?? t("calendar.actionFailed"),
        );
        return;
      }
      setSelectedBooking(null);
      onBookingMutated();
    } catch {
      setActionError(t("calendar.actionFailed"));
    } finally {
      setBusyAction(false);
    }
  };

  const openSlotBooking = (
    resource: CalendarResourceDto,
    slot: AvailabilitySlotDto,
  ) => {
    const slotStartMs = Date.parse(slot.start);
    const slotEndMs = Date.parse(slot.end);
    const match = snapshot.bookings.find(
      (b) =>
        b.resource.id === resource.id &&
        b.status !== "cancelled" &&
        Date.parse(b.start) < slotEndMs &&
        Date.parse(b.end) > slotStartMs,
    );
    if (match) {
      setActionError(null);
      setSelectedBooking(match);
      return;
    }
    if (slot.status === "available" && canCreateBooking) {
      setCreateError(null);
      onOpenCreateDraft({
        resourceId: resource.id,
        start: slot.start,
        end: slot.end,
      });
    }
  };

  const draftResource = createDraft
    ? snapshot.resources.find((r) => r.id === createDraft.resourceId)
    : null;

  return (
    <Panel
      aria-labelledby="booking-cal-heading"
      data-tour="booking-calendar"
      className="flex h-full min-w-0 flex-col gap-3 p-4"
    >
      {/* Row 1: Title + Date controls + Full Calendar link */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarDaysIcon
            className="size-4 shrink-0 text-brand"
            aria-hidden
          />
          <h2
            id="booking-cal-heading"
            className="text-[15px] font-semibold tracking-tight"
          >
            {t("calendar.title")}
          </h2>
          {loading ? (
            <span className="text-[11px] text-muted-foreground">
              {t("calendar.syncing")}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => onNavigateDate(today, snapshot.view)}
          >
            {t("calendar.today")}
          </Button>
          <div className="inline-flex items-center rounded-control border bg-surface">
            <button
              type="button"
              aria-label={t("calendar.prevDay")}
              onClick={() =>
                onNavigateDate(
                  addDaysYmd(snapshot.date, snapshot.view === "week" ? -7 : -1),
                  snapshot.view,
                )
              }
              className="inline-flex h-7 w-6 items-center justify-center hover:bg-muted"
            >
              <ChevronLeftIcon
                className="size-3.5 rtl:rotate-180"
                aria-hidden
              />
            </button>
            <input
              type="date"
              aria-label={t("calendar.selectDate")}
              value={snapshot.date}
              onChange={(e) =>
                e.target.value && onNavigateDate(e.target.value, snapshot.view)
              }
              className="h-7 w-[112px] bg-transparent px-1.5 font-mono text-[11px] outline-none"
              dir="ltr"
            />
            <button
              type="button"
              aria-label={t("calendar.nextDay")}
              onClick={() =>
                onNavigateDate(
                  addDaysYmd(snapshot.date, snapshot.view === "week" ? 7 : 1),
                  snapshot.view,
                )
              }
              className="inline-flex h-7 w-6 items-center justify-center hover:bg-muted"
            >
              <ChevronRightIcon
                className="size-3.5 rtl:rotate-180"
                aria-hidden
              />
            </button>
          </div>

          <SegmentedControl
            ariaLabel={t("calendar.viewMode")}
            value={snapshot.view}
            onChange={(v) => onNavigateDate(snapshot.date, v)}
            options={[
              { value: "day", label: t("calendar.day") },
              { value: "week", label: t("calendar.week") },
            ]}
          />

          <Link
            href={`/${locale}/app/calendar?date=${snapshot.date}`}
            className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-control border px-2 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <span>{t("calendar.fullCalendar")}</span>
            <ArrowUpRightIcon className="size-3" aria-hidden />
          </Link>
        </div>
      </div>

      {/* Row 2: Tabs + Compact Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
        <div
          role="tablist"
          aria-label={t("calendar.tabsLabel")}
          className="flex flex-wrap gap-1"
        >
          {(["pitches", "games", "events", "academies"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={cn(
                "h-7 whitespace-nowrap rounded-control px-2.5 text-xs font-medium transition-colors",
                tab === k
                  ? "bg-brand font-semibold text-brand-foreground"
                  : "bg-surface text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {t(`calendar.tabs.${k}`)}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Select
            aria-label={t("calendar.filterFacility")}
            data-tour="calendar-facility-filter"
            value={selectedResourceFilter}
            onChange={(e) => onResourceFilterChange(e.target.value)}
            className="h-7 w-36 text-xs"
          >
            <option value="all">{t("calendar.allFacilities")}</option>
            {snapshot.resources.map((r) => (
              <option key={r.id} value={r.id}>
                {shortFacilityLabel(r.nameEn, r.nameAr, locale)}
              </option>
            ))}
          </Select>

          <Select
            aria-label={t("calendar.filterStatus")}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-7 w-32 text-xs"
          >
            <option value="all">{t("calendar.allStatuses")}</option>
            <option value="confirmed">
              {t("calendar.statuses.confirmed")}
            </option>
            <option value="held">{t("calendar.statuses.held")}</option>
            <option value="checked_in">
              {t("calendar.statuses.checked_in")}
            </option>
            <option value="completed">
              {t("calendar.statuses.completed")}
            </option>
          </Select>
        </div>
      </div>

      {/* Compact Color Legend */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        {[
          ["available", "bg-status-available"],
          ["academy", "bg-status-game"],
          ["private", "bg-status-private"],
          ["game", "bg-status-training"],
          ["event", "bg-status-event"],
          ["hold", "bg-status-hold"],
          ["maintenance", "bg-status-maintenance"],
        ].map(([k, dot]) => (
          <span
            key={k}
            className="inline-flex items-center gap-1 whitespace-nowrap"
          >
            <span className={cn("size-2 rounded-full", dot)} aria-hidden />
            {t(`calendar.legend.${k}`)}
          </span>
        ))}
      </div>

      {/* Main grid: TIME AS ROWS × FACILITIES AS COLUMNS (~10 visible rows, internal vertical scroll) */}
      {snapshot.view === "day" && tab === "pitches" ? (
        visibleResources.length === 0 || timeRows.length === 0 ? (
          <p className="rounded-control border bg-surface p-6 text-center text-xs text-muted-foreground">
            {t("calendar.noSlots")}
          </p>
        ) : (
          <div className="relative min-h-0 flex-1 xl:min-h-[430px]">
            <div
              data-tour="calendar-grid"
              className="alwasl-scroll max-h-[430px] overflow-auto rounded-control border xl:absolute xl:inset-0 xl:max-h-none"
            >
              <table
                className={cn(
                  "border-collapse text-xs",
                  visibleResources.length === 1
                    ? "w-auto min-w-[280px]"
                    : "w-full min-w-[540px]",
                )}
              >
                <thead className="sticky top-0 z-20 border-b bg-surface text-muted-foreground">
                  <tr>
                    <th className="sticky start-0 z-30 w-[76px] border-e bg-surface px-2.5 py-2 text-start text-[11px] font-semibold uppercase tracking-wider">
                      {t("calendar.timeCol")}
                    </th>
                    {visibleResources.map((r) => (
                      <th
                        key={r.id}
                        title={`${locale === "ar" ? r.nameAr : r.nameEn} (${r.code})`}
                        className={cn(
                          "whitespace-nowrap border-e px-2 py-2 text-center text-[11px] font-semibold text-foreground last:border-e-0",
                          visibleResources.length === 1
                            ? "w-[180px]"
                            : "min-w-[84px]",
                        )}
                      >
                        {shortFacilityLabel(r.nameEn, r.nameAr, locale)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {timeRows.map((row) => (
                    <tr key={row.start} className="h-[38px] bg-surface-raised">
                      <td
                        dir="ltr"
                        className="sticky start-0 z-10 whitespace-nowrap border-e bg-surface px-2.5 py-1 font-mono text-[11px] tabular-nums text-muted-foreground"
                      >
                        {timeFmt(row.start)}
                      </td>
                      {visibleResources.map((r) => {
                        const slot = slotMapByResource
                          .get(r.id)
                          ?.get(row.start);
                        if (!slot) {
                          return (
                            <td
                              key={r.id}
                              className="border-e bg-muted/15 p-1 last:border-e-0"
                            />
                          );
                        }
                        const sStart = Date.parse(slot.start);
                        const sEnd = Date.parse(slot.end);
                        const booking = snapshot.bookings.find(
                          (b) =>
                            b.resource.id === r.id &&
                            b.status !== "cancelled" &&
                            Date.parse(b.start) < sEnd &&
                            Date.parse(b.end) > sStart,
                        );
                        const matchedAcademy = booking
                          ? matchAcademy(booking.contactName, academies)
                          : null;
                        const cellClass = booking
                          ? booking.status === "held" ||
                            booking.status === "pending_payment"
                            ? "border-status-hold/60 bg-status-hold/20 text-foreground"
                            : (KIND_STYLE[booking.kind] ?? SLOT_STYLE.booked)
                          : SLOT_STYLE[slot.status];

                        return (
                          <td
                            key={r.id}
                            className="border-e p-1 align-middle last:border-e-0"
                          >
                            <button
                              type="button"
                              onClick={() => openSlotBooking(r, slot)}
                              disabled={
                                !booking &&
                                (slot.status !== "available" ||
                                  !canCreateBooking)
                              }
                              title={
                                booking
                                  ? `${booking.contactName ?? booking.reference} (${booking.kind}) · ${timeFmt(booking.start)}–${timeFmt(booking.end)}`
                                  : `${shortFacilityLabel(r.nameEn, r.nameAr, locale)} · ${t(`calendar.slotStates.${slot.status}`)}${slot.price ? ` · ${moneyFmt(slot.price.amountMinor, slot.price.currency)}` : ""}`
                              }
                              className={cn(
                                "flex h-[30px] w-full items-center justify-center gap-1 overflow-hidden rounded-[4px] border px-1.5 text-[11px] font-medium whitespace-nowrap transition-colors disabled:cursor-default",
                                cellClass,
                              )}
                            >
                              {booking ? (
                                <>
                                  {matchedAcademy ? (
                                    <AcademyLogo
                                      academyId={matchedAcademy.id}
                                      slug={matchedAcademy.slug}
                                      name={matchedAcademy.nameEn}
                                      color={matchedAcademy.color}
                                      logoMode={matchedAcademy.logoMode}
                                      logoStoragePath={
                                        matchedAcademy.logoStoragePath
                                      }
                                      size="calendar"
                                    />
                                  ) : null}
                                  <span className="truncate font-semibold">
                                    {booking.contactName ?? booking.reference}
                                  </span>
                                </>
                              ) : (
                                <span className="truncate">
                                  {t(`calendar.slotStates.${slot.status}`)}
                                </span>
                              )}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : filteredBookings.length === 0 ? (
        <p className="rounded-control border bg-surface p-6 text-center text-xs text-muted-foreground">
          {t("calendar.noMatchingBookings")}
        </p>
      ) : (
        <ul className="grid max-h-[410px] content-start gap-2 overflow-y-auto xl:max-h-none xl:min-h-0 xl:flex-1 xl:basis-0">
          {filteredBookings.map((b) => {
            const matchedAcademy = matchAcademy(b.contactName, academies);
            return (
              <li key={b.id}>
                <button
                  type="button"
                  onClick={() => {
                    setActionError(null);
                    setSelectedBooking(b);
                  }}
                  className={cn(
                    "flex w-full flex-wrap items-center justify-between gap-2.5 rounded-control border px-3 py-2 text-start text-xs transition-colors hover:border-brand/60",
                    KIND_STYLE[b.kind] ?? "bg-surface-raised",
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {matchedAcademy ? (
                      <AcademyLogo
                        academyId={matchedAcademy.id}
                        slug={matchedAcademy.slug}
                        name={matchedAcademy.nameEn}
                        color={matchedAcademy.color}
                        logoMode={matchedAcademy.logoMode}
                        logoStoragePath={matchedAcademy.logoStoragePath}
                        size="dropdown"
                      />
                    ) : null}
                    <div className="grid min-w-0 gap-0.5">
                      <span className="truncate font-semibold">
                        {b.contactName ?? b.reference} ·{" "}
                        {shortFacilityLabel(
                          b.resource.nameEn,
                          b.resource.nameAr,
                          locale,
                        )}
                      </span>
                      <span className="text-muted-foreground" dir="ltr">
                        {dtFmt(b.start)} – {timeFmt(b.end)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className="font-mono font-semibold tabular-nums"
                      dir="ltr"
                    >
                      {moneyFmt(b.price.amountMinor, b.price.currency)}
                    </span>
                    <Badge
                      dot
                      tone={
                        b.status === "confirmed" || b.status === "checked_in"
                          ? "success"
                          : "warning"
                      }
                    >
                      {b.status}
                    </Badge>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {/* Booking Detail Drawer */}
      {selectedBooking ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("calendar.drawerTitle")}
          className="fixed inset-0 z-[var(--z-drawer)] flex justify-end bg-black/60 backdrop-blur-[1px]"
        >
          <div className="flex h-full w-full max-w-md flex-col gap-4 overflow-y-auto border-s bg-popover p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b pb-3">
              <div className="grid gap-0.5">
                <span
                  className="font-mono text-xs text-muted-foreground"
                  dir="ltr"
                >
                  {selectedBooking.reference}
                </span>
                <h3 className="text-lg font-semibold">
                  {selectedBooking.contactName ?? t("calendar.walkInBooking")}
                </h3>
              </div>
              <button
                type="button"
                aria-label={tc("close")}
                onClick={() => setSelectedBooking(null)}
                className="rounded-control p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <XIcon className="size-4" aria-hidden />
              </button>
            </div>

            {actionError ? <Alert tone="danger">{actionError}</Alert> : null}

            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 text-sm">
              <dt className="text-muted-foreground">
                {t("calendar.facilityCol")}
              </dt>
              <dd className="font-medium">
                {locale === "ar"
                  ? selectedBooking.resource.nameAr
                  : selectedBooking.resource.nameEn}
              </dd>

              <dt className="text-muted-foreground">
                {t("calendar.dateAndTime")}
              </dt>
              <dd dir="ltr">
                {dtFmt(selectedBooking.start)} – {timeFmt(selectedBooking.end)}
              </dd>

              <dt className="text-muted-foreground">
                {t("calendar.duration")}
              </dt>
              <dd className="tabular-nums">
                {Math.round(
                  (Date.parse(selectedBooking.end) -
                    Date.parse(selectedBooking.start)) /
                    60_000,
                )}{" "}
                min
              </dd>

              <dt className="text-muted-foreground">
                {t("calendar.bookingValue")}
              </dt>
              <dd className="font-mono font-semibold tabular-nums" dir="ltr">
                {moneyFmt(
                  selectedBooking.price.amountMinor,
                  selectedBooking.price.currency,
                )}
              </dd>

              <dt className="text-muted-foreground">
                {t("calendar.bookingStatus")}
              </dt>
              <dd>
                <Badge
                  dot
                  tone={
                    selectedBooking.status === "confirmed"
                      ? "success"
                      : "warning"
                  }
                >
                  {selectedBooking.status}
                </Badge>
              </dd>

              <dt className="text-muted-foreground">
                {t("calendar.bookingSource")}
              </dt>
              <dd>{selectedBooking.channel}</dd>

              {selectedBooking.contactPhone ? (
                <>
                  <dt className="text-muted-foreground">
                    {t("calendar.phone")}
                  </dt>
                  <dd dir="ltr">{selectedBooking.contactPhone}</dd>
                </>
              ) : null}

              <dt className="text-muted-foreground">
                {t("calendar.paymentStatus")}
              </dt>
              <dd className="text-muted-foreground">
                — ({t("readiness.financePhase")})
              </dd>
            </dl>

            <div className="mt-auto flex flex-wrap gap-2 border-t pt-4">
              {canModifyBooking &&
              (selectedBooking.status === "held" ||
                selectedBooking.status === "pending_payment") ? (
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  disabled={busyAction}
                  onClick={() =>
                    handleTransition(selectedBooking.id, "confirmed")
                  }
                >
                  {t("calendar.confirmBooking")}
                </Button>
              ) : null}
              {canModifyBooking && selectedBooking.status === "confirmed" ? (
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  disabled={busyAction}
                  onClick={() =>
                    handleTransition(selectedBooking.id, "checked_in")
                  }
                >
                  {t("calendar.checkIn")}
                </Button>
              ) : null}
              {canCancelBooking &&
              selectedBooking.status !== "cancelled" &&
              selectedBooking.status !== "completed" ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busyAction}
                  onClick={() =>
                    handleTransition(selectedBooking.id, "cancelled")
                  }
                >
                  {t("calendar.cancelBooking")}
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Create Booking Modal */}
      <Dialog
        open={Boolean(createDraft)}
        onOpenChange={(open) => !open && onOpenCreateDraft(null)}
      >
        <DialogContent
          title={t("calendar.createTitle")}
          closeLabel={tc("close")}
        >
          {createDraft ? (
            <form onSubmit={handleCreateSubmit} className="grid gap-4">
              {createError ? <Alert tone="danger">{createError}</Alert> : null}

              <div className="rounded-control border bg-surface px-3 py-2 text-xs">
                <div className="font-semibold">
                  {draftResource
                    ? shortFacilityLabel(
                        draftResource.nameEn,
                        draftResource.nameAr,
                        locale,
                      )
                    : createDraft.resourceId}
                </div>
                <div className="text-muted-foreground" dir="ltr">
                  {dtFmt(createDraft.start)} – {timeFmt(createDraft.end)}
                </div>
              </div>

              <Field label={t("calendar.bookingKind")} htmlFor="cb-kind">
                <Select
                  id="cb-kind"
                  value={draftKind}
                  onChange={(e) => setDraftKind(e.target.value)}
                >
                  <option value="customer">
                    {t("calendar.legend.private")}
                  </option>
                  <option value="academy">
                    {t("calendar.legend.academy")}
                  </option>
                  <option value="game">{t("calendar.legend.game")}</option>
                  <option value="event">{t("calendar.legend.event")}</option>
                </Select>
              </Field>

              <Field label={t("calendar.customerOrAcademy")} htmlFor="cb-name">
                <Input
                  id="cb-name"
                  value={draftContactName}
                  onChange={(e) => setDraftContactName(e.target.value)}
                  placeholder="e.g. PSG Academy UAE"
                />
              </Field>

              <Field label={t("calendar.phone")} htmlFor="cb-phone">
                <Input
                  id="cb-phone"
                  type="tel"
                  dir="ltr"
                  value={draftContactPhone}
                  onChange={(e) => setDraftContactPhone(e.target.value)}
                  placeholder="+971501234567"
                />
              </Field>

              <Field label={t("calendar.notes")} htmlFor="cb-notes">
                <Input
                  id="cb-notes"
                  value={draftNotes}
                  onChange={(e) => setDraftNotes(e.target.value)}
                />
              </Field>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenCreateDraft(null)}
                >
                  {tc("close")}
                </Button>
                <Button
                  type="submit"
                  variant="brand"
                  size="sm"
                  disabled={creating}
                  className="gap-1.5"
                >
                  <PlusIcon className="size-3.5" aria-hidden />
                  {t("calendar.createConfirm")}
                </Button>
              </div>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
