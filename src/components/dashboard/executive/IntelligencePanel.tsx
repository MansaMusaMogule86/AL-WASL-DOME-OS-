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
  SparklesIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useIntelligence } from "@/components/dashboard/intelligence-context";
import { IntelligenceChat } from "@/components/intelligence/chat";
import type { ExecutiveDashboardData } from "@/modules/dashboard/server/executive";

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
 * Al Wasl Intelligence (D-062) docked panel + Quick Actions.
 * Controlled globally by the header Intelligence button and sidebar Command Center item.
 * Docks as a dedicated 328px right workspace panel on wide desktops (2xl+) and opens as an
 * accessible portal drawer on smaller viewports — never renders a floating overlay button.
 */
export function IntelligencePanel({
  locale,
  canCreateBooking,
  canManageAcademies,
  canViewAudit,
  isOwner,
  onQuickCreateBooking,
  onFocusOccupancy,
}: IntelligencePanelProps) {
  const t = useTranslations("executive");
  const { isWideDesktop, desktopOpen, drawerOpen, close, registerPanel } = useIntelligence();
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

  const [chatKey, setChatKey] = useState(0);
  const tc = useTranslations("intelligence");
  const suggestions = ["s1", "s2", "s3", "s4"].map((k) => tc(`suggestions.${k}`));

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
          {true ? (
            <button
              type="button"
              onClick={() => setChatKey((k) => k + 1)}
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

      {/* D-062: the real assistant (Claude over typed, permission-checked tools; changes need confirmation) */}
      <IntelligenceChat key={chatKey} compact locale={locale} suggestions={suggestions} />
      <Link href={`/${locale}/app/intelligence`} className="text-[11px] font-semibold text-ring underline">
        {tc("openFull")}
      </Link>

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

          {[
            { key: "monthlyReport", Icon: FileSpreadsheetIcon, href: "app/finance/reports" },
            { key: "addAffiliate", Icon: HandshakeIcon, href: "app/affiliates/directory" },
            { key: "outstandingInvoices", Icon: ReceiptIcon, href: "app/finance/invoices" },
          ].map(({ key, Icon, href }) => (
            <Link
              key={key}
              href={`/${locale}/${href}`}
              className="flex h-8 items-center gap-2 rounded-control border bg-surface px-2.5 font-medium hover:border-brand/60 hover:bg-muted"
            >
              <Icon className="size-3.5 text-muted-foreground" aria-hidden />
              <span className="truncate">{t(`quickActions.${key}`)}</span>
            </Link>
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
