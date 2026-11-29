import { useTranslations } from "next-intl";
import { Alert, Badge, type StatusTone } from "@/components/ui/primitives";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";
import { formatDateTime } from "@/lib/dates";

/** Shared pieces for the operations pages (reservations, blocks, recurring, bulk, check-in). */
export type Search = Record<string, string | string[] | undefined>;
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `?ok=` / `?error=` round-trip from the server actions → translated alert (never raw server text). */
export function BookingNotice({ sp }: { sp: Search }) {
  const t = useTranslations("bookingOps");
  const ok = one(sp.ok);
  const error = one(sp.error);
  if (error) {
    return (
      <Alert tone="danger" role="alert">
        {t.has(`errors.${error}`) ? t(`errors.${error}`) : t("errors.generic")}
      </Alert>
    );
  }
  if (ok && t.has(`ok.${ok}`)) return <Alert tone="success">{t(`ok.${ok}`)}</Alert>;
  return null;
}

const TONES: Record<string, StatusTone> = {
  held: "warning",
  pending_payment: "warning",
  confirmed: "success",
  checked_in: "info",
  completed: "neutral",
  cancelled: "danger",
  no_show: "danger",
  expired: "neutral",
  active: "success",
  ended: "neutral",
};

export function BookingStatus({ status }: { status: string }) {
  const t = useTranslations("bookingOps.status");
  return (
    <Badge dot tone={TONES[status] ?? "neutral"}>
      {t.has(status) ? t(status) : status}
    </Badge>
  );
}

export function BookingKind({ kind }: { kind: string }) {
  const t = useTranslations("bookingOps.kind");
  return <span>{t.has(kind) ? t(kind) : kind}</span>;
}

export function Amount({ minor, currency, locale }: { minor: string; currency: string; locale: "en" | "ar" }) {
  if (!isCurrencyCode(currency)) return <span dir="ltr">{minor} {currency}</span>;
  return (
    <span dir="ltr" className="tabular whitespace-nowrap">
      {formatMoney(money(BigInt(minor), currency), locale)}
    </span>
  );
}

/** Single-line "Mon 1 Dec, 14:00–15:00" in the venue time zone. */
export function When({ start, end, locale }: { start: string; end: string; locale: "en" | "ar" }) {
  const day = formatDateTime(new Date(start), locale, undefined, { weekday: "short", day: "numeric", month: "short" });
  const hm = (iso: string) => formatDateTime(new Date(iso), locale, undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
  return (
    <span className="tabular whitespace-nowrap" dir="ltr">
      {day}, {hm(start)}–{hm(end)}
    </span>
  );
}

export const btnPrimary = "inline-flex h-9 items-center rounded-control bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-brand-hover";
export const btnOutline = "inline-flex h-9 items-center rounded-control border border-input bg-background px-4 text-sm font-medium hover:bg-muted";
export const btnDanger = "inline-flex h-9 items-center rounded-control bg-danger px-4 text-sm font-medium text-danger-foreground hover:opacity-90";
