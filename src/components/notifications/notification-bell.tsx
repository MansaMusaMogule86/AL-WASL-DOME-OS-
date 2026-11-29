"use client";

import { BellIcon, CheckCheckIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DropdownMenu as DM } from "radix-ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { NOTIFICATIONS_EVENT } from "./notifications-sync";
import { messageKey, messageValues, safeLink, severityTone, type NotificationItem } from "@/modules/notifications/catalogue";

const POLL_MS = 60_000;
const PREVIEW = 8;

const dotTone: Record<string, string> = {
  info: "bg-info", success: "bg-success", warning: "bg-warning", danger: "bg-danger", neutral: "bg-muted-foreground",
};

/**
 * Header bell: unread badge + the latest notifications. Polls the REST API every minute while the tab is visible and
 * refreshes on focus and when opened (no realtime socket — Supabase Realtime is not part of the stack yet).
 */
export function NotificationBell({ locale }: { locale: "en" | "ar" }) {
  const t = useTranslations("notifications");
  const router = useRouter();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const res = await fetch(`/api/v1/notifications?limit=${PREVIEW}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { data: NotificationItem[]; unreadCount: number };
      setItems(body.data);
      setUnread(body.unreadCount);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void load();
    };
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, POLL_MS);
    // The notifications page announces server-side changes; reload so list and badge match it.
    const changed = () => void load();
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    window.addEventListener(NOTIFICATIONS_EVENT, changed);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
      window.removeEventListener(NOTIFICATIONS_EVENT, changed);
    };
  }, [load]);

  const mark = useCallback(async (body: { ids?: string[]; all?: true }) => {
    try {
      const res = await fetch("/api/v1/notifications/read", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const r = (await res.json()) as { unreadCount: number };
        setUnread(r.unreadCount);
        const now = new Date().toISOString();
        setItems((list) => list.map((n) => (body.all || body.ids?.includes(n.id) ? { ...n, readAt: n.readAt ?? now } : n)));
      }
    } catch {
      /* the next poll reconciles */
    }
  }, []);

  const openItem = (n: NotificationItem) => {
    if (!n.readAt) void mark({ ids: [n.id] });
    const href = safeLink(locale, n.linkPath);
    if (href) router.push(href);
  };

  const badge = unread > 99 ? "99+" : String(unread);

  return (
    <DM.Root onOpenChange={(open) => open && void load()}>
      <DM.Trigger
        className="relative rounded-control p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-label={t("bellUnread", { count: unread })}
        data-testid="notification-bell"
      >
        <BellIcon className="size-4" aria-hidden />
        {unread > 0 ? (
          <span
            aria-hidden
            className="absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold leading-none text-danger-foreground tabular-nums"
          >
            {badge}
          </span>
        ) : null}
      </DM.Trigger>
      <DM.Portal>
        <DM.Content
          align="end"
          sideOffset={8}
          className="z-[var(--z-popover)] w-[min(22rem,calc(100vw-1.5rem))] rounded-panel border bg-popover text-sm shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
            <DM.Label className="font-medium">{t("title")}</DM.Label>
            {unread > 0 ? (
              <DM.Item
                className="flex cursor-pointer items-center gap-1 rounded-control px-2 py-1 text-xs text-muted-foreground outline-none hover:bg-muted focus:bg-muted"
                onSelect={(e) => {
                  e.preventDefault();
                  void mark({ all: true });
                }}
              >
                <CheckCheckIcon className="size-3.5" aria-hidden />
                {t("markAllRead")}
              </DM.Item>
            ) : null}
          </div>

          <div className="max-h-[min(26rem,70vh)] overflow-y-auto py-1">
            {failed && items.length === 0 ? (
              <p className="px-3 py-4 text-muted-foreground">{t("loadError")}</p>
            ) : items.length === 0 ? (
              <p className="px-3 py-4 text-muted-foreground">{t("empty")}</p>
            ) : (
              items.map((n) => {
                const values = messageValues(n, locale, { someone: t("someone") });
                const key = messageKey(n.kind);
                return (
                  <DM.Item
                    key={n.id}
                    onSelect={() => openItem(n)}
                    className={cn(
                      "flex cursor-pointer gap-2.5 px-3 py-2 outline-none hover:bg-muted focus:bg-muted",
                      !n.readAt && "bg-brand/5",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : dotTone[severityTone(n.severity)])}
                    />
                    <span className="grid min-w-0 gap-0.5">
                      <span className={cn("truncate", !n.readAt && "font-medium")}>
                        {!n.readAt ? <span className="sr-only">{t("unread")}: </span> : null}
                        {t(`kinds.${key}.title`, values)}
                      </span>
                      <span className="line-clamp-2 text-xs text-muted-foreground">{t(`kinds.${key}.body`, values)}</span>
                      <time dateTime={n.createdAt} className="text-[11px] text-muted-foreground">
                        {formatDateTime(new Date(n.createdAt), locale)}
                      </time>
                    </span>
                  </DM.Item>
                );
              })
            )}
          </div>

          <div className="border-t p-1">
            <DM.Item asChild>
              <Link
                href={`/${locale}/app/notifications`}
                className="block rounded-control px-2 py-1.5 text-center text-xs font-medium outline-none hover:bg-muted focus:bg-muted"
              >
                {t("viewAll")}
              </Link>
            </DM.Item>
          </div>
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}
