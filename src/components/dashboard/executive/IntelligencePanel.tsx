"use client";

import {
  ActivityIcon,
  CalendarPlusIcon,
  FileSpreadsheetIcon,
  GaugeIcon,
  GraduationCapIcon,
  HandshakeIcon,
  PanelRightCloseIcon,
  ReceiptIcon,
  RotateCcwIcon,
  ScrollTextIcon,
  SendHorizontalIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useIntelligence } from "@/components/dashboard/intelligence-context";
import { Button } from "@/components/ui/button";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { ExecutiveDashboardData } from "@/modules/dashboard/server/executive";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  rows?: { label: string; value: string }[];
  link?: { href: string; label: string };
}

export interface IntelligencePanelProps {
  locale: "en" | "ar";
  data: ExecutiveDashboardData;
  canCreateBooking: boolean;
  canManageAcademies: boolean;
  canViewAudit: boolean;
  isOwner: boolean;
  onQuickCreateBooking: () => void;
  onFocusOccupancy: () => void;
}

/**
 * Deterministic, permission-aware operational assistant + Quick Actions.
 * Controlled globally by the header Intelligence button and sidebar Command Center item.
 * Docks as a dedicated 328px right workspace panel on wide desktops (2xl+) and opens as an
 * accessible portal drawer on smaller viewports — never renders a floating overlay button.
 */
export function IntelligencePanel({
  locale,
  data,
  canCreateBooking,
  canManageAcademies,
  canViewAudit,
  isOwner,
  onQuickCreateBooking,
  onFocusOccupancy,
}: IntelligencePanelProps) {
  const t = useTranslations("executive");
  const { isWideDesktop, desktopOpen, drawerOpen, close, registerPanel } = useIntelligence();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const seqRef = useRef(0);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => registerPanel(), [registerPanel]);

  // Escape closes the slide-over drawer and restores keyboard focus to the trigger button.
  useEffect(() => {
    if (!drawerOpen) return;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen, close]);

  const fmtMoney = (minor: number, currency = "AED") =>
    isCurrencyCode(currency) ? formatMoney(money(BigInt(minor), currency), locale) : `${minor} ${currency}`;

  const answerQuestion = (question: string, id: string): ChatMessage => {
    const q = question.toLowerCase();

    if (q.includes("available") || q.includes("pitch") || q.includes("متاح") || q.includes("ملعب")) {
      const avail = data.liveResources.filter((r) => r.state === "available");
      return {
        id,
        role: "assistant",
        text:
          avail.length > 0
            ? t("ai.answers.availableCount", { count: avail.length })
            : t("ai.answers.noneAvailable"),
        rows: data.liveResources.slice(0, 6).map((r) => ({
          label: locale === "ar" ? r.nameAr : r.nameEn,
          value: t(`pitches.states.${r.state}`),
        })),
        link: { href: `/${locale}/app/facilities`, label: t("ai.openFacilities") },
      };
    }

    if (q.includes("booking") || q.includes("today") || q.includes("حجز") || q.includes("اليوم")) {
      return {
        id,
        role: "assistant",
        text: t("ai.answers.bookingsSummary", { count: data.kpis.totalBookings.count }),
        rows: [
          { label: t("kpis.totalBookings"), value: String(data.kpis.totalBookings.count) },
          { label: t("kpis.activeCustomers"), value: String(data.kpis.activeCustomers.count) },
          {
            label: t("kpis.pitchOccupancy"),
            value: data.kpis.pitchOccupancy ? `${data.kpis.pitchOccupancy.percent}%` : "—",
          },
        ],
        link: { href: `/${locale}/app/facilities`, label: t("ai.openFacilities") },
      };
    }

    if (q.includes("revenue") || q.includes("money") || q.includes("إيراد") || q.includes("دخل")) {
      return {
        id,
        role: "assistant",
        text: t("ai.answers.bookedValueOnly"),
        rows: [
          {
            label: t("kpis.bookedValue"),
            value: fmtMoney(data.kpis.bookedValue.amountMinor, data.kpis.bookedValue.currency),
          },
          { label: t("ai.collectedCashLabel"), value: t("readiness.financePhase") },
        ],
        link: { href: `/${locale}/app/readiness`, label: t("widgets.viewReadiness") },
      };
    }

    if (q.includes("affiliate") || q.includes("commission") || q.includes("عمول") || q.includes("شريك")) {
      return {
        id,
        role: "assistant",
        text: t("ai.answers.affiliatePending"),
        link: { href: `/${locale}/app/readiness`, label: t("widgets.viewReadiness") },
      };
    }

    if (q.includes("academ") || q.includes("أكاديم")) {
      return {
        id,
        role: "assistant",
        text: t("ai.answers.academiesCount", { count: data.academies.length }),
        rows: data.academies.slice(0, 4).map((a) => ({
          label: locale === "ar" && a.nameAr ? a.nameAr : a.nameEn,
          value: a.verificationStatus,
        })),
        link: { href: `/${locale}/app/academies/directory`, label: t("hero.academies") },
      };
    }

    return {
      id,
      role: "assistant",
      text: t("ai.answers.fallbackReadiness"),
      link: { href: `/${locale}/app/readiness`, label: t("widgets.viewReadiness") },
    };
  };

  const ask = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const uId = `u-${++seqRef.current}`;
    const aId = `a-${++seqRef.current}`;
    const userMsg: ChatMessage = { id: uId, role: "user", text: trimmed };
    const reply = answerQuestion(trimmed, aId);
    setMessages((prev) => [...prev, userMsg, reply]);
    setInput("");
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    ask(input);
  };

  const suggestions = [
    t("ai.suggestions.bookingsToday"),
    t("ai.suggestions.pitchAvailable"),
    t("ai.suggestions.revenueMonth"),
    t("ai.suggestions.academiesStatus"),
    t("ai.suggestions.affiliateCommission"),
  ];

  const panelBody = (
    <div className="flex h-full flex-col gap-3">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-control bg-brand/15 text-brand">
            <SparklesIcon className="size-4" aria-hidden />
          </span>
          <div className="grid min-w-0 leading-tight">
            <h2 className="truncate text-sm font-semibold">{t("ai.title")}</h2>
            <span className="truncate text-[11px] text-muted-foreground">{t("ai.subtitle")}</span>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {messages.length > 0 ? (
            <button
              type="button"
              onClick={() => setMessages([])}
              title={t("ai.newChat")}
              aria-label={t("ai.newChat")}
              className="rounded-control p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <RotateCcwIcon className="size-3.5" aria-hidden />
            </button>
          ) : null}
          <button
            ref={drawerOpen ? closeBtnRef : undefined}
            type="button"
            onClick={() => close(true)}
            title={t("ai.collapse")}
            aria-label={t("ai.collapse")}
            data-testid="intelligence-close-btn"
            className="rounded-control p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {drawerOpen ? (
              <XIcon className="size-4" aria-hidden />
            ) : (
              <PanelRightCloseIcon className="size-4 rtl:rotate-180" aria-hidden />
            )}
          </button>
        </div>
      </div>

      {/* Deterministic operational scope notice */}
      <p className="rounded-control border bg-surface px-2.5 py-2 text-[11px] text-muted-foreground">
        {t("ai.scopeNotice")}
      </p>

      {/* Conversation feed / Suggested prompts */}
      <div className="alwasl-scroll flex min-h-[200px] flex-1 flex-col gap-2.5 overflow-y-auto pe-0.5">
        {messages.length === 0 ? (
          <div className="grid gap-1.5">
            <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {t("ai.suggestedTitle")}
            </span>
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => ask(s)}
                className="rounded-control border bg-surface px-2.5 py-2 text-start text-xs text-foreground transition-colors hover:border-brand/60 hover:bg-muted"
              >
                {s}
              </button>
            ))}
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={cn(
                "grid gap-1.5 rounded-control px-3 py-2 text-xs",
                m.role === "user"
                  ? "ms-6 bg-brand text-brand-foreground font-medium"
                  : "me-2 border bg-surface text-foreground",
              )}
            >
              <p>{m.text}</p>
              {m.rows && m.rows.length > 0 ? (
                <dl className="grid gap-1 border-t pt-1.5 text-[11px]">
                  {m.rows.map((r) => (
                    <div key={r.label} className="flex justify-between gap-2">
                      <dt className="truncate text-muted-foreground">{r.label}</dt>
                      <dd className="shrink-0 font-mono font-semibold tabular" dir="ltr">
                        {r.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {m.link ? (
                <Link href={m.link.href} className="text-[11px] font-semibold underline">
                  {m.link.label}
                </Link>
              ) : null}
            </div>
          ))
        )}
      </div>

      {/* Chat input */}
      <form onSubmit={onSubmit} className="flex items-center gap-1.5 border-t pt-2.5">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t("ai.placeholder")}
          aria-label={t("ai.placeholder")}
          className="h-9 min-w-0 flex-1 rounded-control border border-input bg-background px-2.5 text-xs outline-none focus-visible:border-brand"
        />
        <Button type="submit" variant="brand" size="sm" aria-label={t("ai.send")} className="h-9 w-9 shrink-0 p-0">
          <SendHorizontalIcon className="size-3.5 rtl:rotate-180" aria-hidden />
        </Button>
      </form>

      {/* Quick Actions */}
      <div className="grid gap-2 border-t pt-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t("quickActions.title")}
        </h3>
        <div className="grid gap-1.5 text-xs">
          {canCreateBooking ? (
            <button
              type="button"
              onClick={onQuickCreateBooking}
              className="flex h-8 items-center gap-2 rounded-control border bg-surface px-2.5 font-medium hover:border-brand/60 hover:bg-muted"
            >
              <CalendarPlusIcon className="size-3.5 text-brand" aria-hidden />
              <span className="truncate">{t("quickActions.createBooking")}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={onFocusOccupancy}
            className="flex h-8 items-center gap-2 rounded-control border bg-surface px-2.5 font-medium hover:border-brand/60 hover:bg-muted"
          >
            <ActivityIcon className="size-3.5 text-brand" aria-hidden />
            <span className="truncate">{t("quickActions.checkUtilization")}</span>
          </button>

          {canManageAcademies ? (
            <Link
              href={`/${locale}/app/academies/new`}
              className="flex h-8 items-center gap-2 rounded-control border bg-surface px-2.5 font-medium hover:border-brand/60 hover:bg-muted"
            >
              <GraduationCapIcon className="size-3.5 text-brand" aria-hidden />
              <span className="truncate">{t("quickActions.addAcademy")}</span>
            </Link>
          ) : null}

          {canViewAudit ? (
            <Link
              href={`/${locale}/app/audit`}
              className="flex h-8 items-center gap-2 rounded-control border bg-surface px-2.5 font-medium hover:border-brand/60 hover:bg-muted"
            >
              <ScrollTextIcon className="size-3.5 text-muted-foreground" aria-hidden />
              <span className="truncate">{t("quickActions.auditLog")}</span>
            </Link>
          ) : null}

          {isOwner ? (
            <Link
              href={`/${locale}/app/readiness`}
              className="flex h-8 items-center gap-2 rounded-control border bg-surface px-2.5 font-medium hover:border-brand/60 hover:bg-muted"
            >
              <GaugeIcon className="size-3.5 text-muted-foreground" aria-hidden />
              <span className="truncate">{t("quickActions.readiness")}</span>
            </Link>
          ) : null}

          {/* Explicitly unavailable pending-phase quick actions */}
          {[
            { key: "monthlyReport", Icon: FileSpreadsheetIcon },
            { key: "addAffiliate", Icon: HandshakeIcon },
            { key: "outstandingInvoices", Icon: ReceiptIcon },
          ].map(({ key, Icon }) => (
            <button
              key={key}
              type="button"
              disabled
              title={t("quickActions.unavailableHint")}
              className="flex h-8 items-center justify-between gap-2 rounded-control border border-dashed bg-surface/50 px-2.5 text-muted-foreground opacity-65"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Icon className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">{t(`quickActions.${key}`)}</span>
              </span>
              <span className="shrink-0 text-[10px]">{t("readiness.pending")}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Dedicated right workspace panel on wide desktops (2xl+) */}
      {isWideDesktop && desktopOpen ? (
        <aside
          id="alwasl-intelligence-panel"
          aria-label={t("ai.title")}
          data-tour="intelligence-panel"
          data-testid="intelligence-desktop-panel"
          className="hidden w-[328px] shrink-0 2xl:block"
        >
          <div className="alwasl-scroll sticky top-[72px] flex h-[calc(100dvh-5.5rem)] flex-col overflow-y-auto rounded-panel border bg-surface-raised p-3.5">
            {panelBody}
          </div>
        </aside>
      ) : null}

      {/* Accessible portal slide-over drawer below 2xl — unmounted when closed so no overlay blocks interactions */}
      {!isWideDesktop && drawerOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              id="alwasl-intelligence-panel"
              role="dialog"
              aria-modal="true"
              aria-label={t("ai.title")}
              data-testid="intelligence-drawer"
              className="fixed inset-0 z-[var(--z-drawer)] flex justify-end 2xl:hidden"
            >
              <button
                type="button"
                aria-label={t("ai.collapse")}
                onClick={() => close(true)}
                className="fixed inset-0 bg-black/60 backdrop-blur-[1px]"
              />
              <div
                data-tour="intelligence-panel"
                className="alwasl-scroll relative z-10 h-full w-full max-w-[360px] overflow-y-auto border-s bg-popover p-4 shadow-2xl"
              >
                {panelBody}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
