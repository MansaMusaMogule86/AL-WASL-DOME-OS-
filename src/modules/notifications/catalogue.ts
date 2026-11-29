/**
 * Notification vocabulary shared by server and client (no server imports). Kinds are produced by the
 * database trigger app_private.notify_from_audit (migration 1400, D-049); keep both lists in step —
 * tests/unit/notifications.test.ts checks every kind has en + ar text.
 */
import { BUSINESS_TIME_ZONE, formatDateTime } from "@/lib/dates";

export const NOTIFICATION_CATEGORIES = ["bookings", "approvals", "academies", "staff", "system"] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_KINDS = [
  "booking.confirmed", "booking.block_scheduled", "booking.cancelled", "booking.no_show",
  "series.created", "series.cancelled",
  "contract.approval_requested", "contract.approved", "contract.returned", "contract.rejected",
  "contract.suspended", "contract.ended", "contract.terminated",
  "staff.member_joined", "staff.role_changed", "staff.member_suspended",
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export type NotificationSeverity = "info" | "success" | "warning" | "critical";

export interface NotificationItem {
  id: string;
  category: NotificationCategory;
  kind: string;
  severity: NotificationSeverity;
  params: Record<string, unknown>;
  linkPath: string | null;
  readAt: string | null;
  createdAt: string;
}

export const isCategory = (v: unknown): v is NotificationCategory =>
  typeof v === "string" && (NOTIFICATION_CATEGORIES as readonly string[]).includes(v);

const isKnownKind = (k: string): k is NotificationKind => (NOTIFICATION_KINDS as readonly string[]).includes(k);

/** Translation key (under `notifications.kinds`) for a kind; unknown kinds fall back to a generic message. */
export function messageKey(kind: string): string {
  return isKnownKind(kind) ? kind.replace(".", "_") : "unknown";
}

/** Only in-app paths are followed; anything else is ignored (defence in depth over the SQL check). */
export function safeLink(locale: "en" | "ar", linkPath: string | null): string | null {
  if (!linkPath || !/^\/app(\/[A-Za-z0-9_./?=&-]*)?$/.test(linkPath) || linkPath.includes("..")) return null;
  return `/${locale}${linkPath}`;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

function weekdayName(isoWeekday: number, locale: "en" | "ar"): string {
  // 2024-01-01 was a Monday (ISO 1).
  const d = new Date(Date.UTC(2024, 0, isoWeekday, 12));
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-AE" : "en-AE", { weekday: "long", timeZone: "UTC" }).format(d);
}

function businessDate(v: string, locale: "en" | "ar"): string {
  return formatDateTime(new Date(`${v}T12:00:00Z`), locale, "UTC", { dateStyle: "medium" });
}

/**
 * ICU values for a notification's title/body, in the reader's language and Asia/Dubai time.
 * Missing values become "—" (or the supplied fallback) so a message never renders a raw placeholder.
 */
export function messageValues(
  n: Pick<NotificationItem, "params">,
  locale: "en" | "ar",
  fallback: { someone: string } = { someone: "—" },
): Record<string, string> {
  const p = n.params;
  const byLocale = (en: unknown, ar: unknown) => (locale === "ar" ? (str(ar) ?? str(en)) : (str(en) ?? str(ar))) ?? "—";
  const when = (v: unknown) => {
    const s = str(v);
    if (!s) return "—";
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? "—" : formatDateTime(d, locale, BUSINESS_TIME_ZONE);
  };
  const date = (v: unknown) => {
    const s = str(v);
    return s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? businessDate(s, locale) : "—";
  };
  const wd = typeof p.weekday === "number" && p.weekday >= 1 && p.weekday <= 7 ? weekdayName(p.weekday, locale) : "—";
  return {
    reference: str(p.reference) ?? "—",
    resource: byLocale(p.resourceEn, p.resourceAr),
    start: when(p.start),
    title: str(p.title) ?? "—",
    academy: byLocale(p.academyEn, p.academyAr),
    reason: str(p.reason) ?? "—",
    name: str(p.name) ?? fallback.someone,
    role: byLocale(p.roleEn, p.roleAr),
    weekday: wd,
    time: str(p.time) ?? "—",
    from: date(p.from),
    to: date(p.to),
  };
}

export const severityTone = (s: NotificationSeverity) =>
  (({ info: "info", success: "success", warning: "warning", critical: "danger" }) as const)[s] ?? "neutral";
