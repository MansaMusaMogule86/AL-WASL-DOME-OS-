import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Amount } from "@/components/bookings/ops-ui";
import { Badge, type StatusTone } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/dates";
import { billingAction } from "@/modules/billing/server/actions";

export function BillingForm({ op, back, locale, children, className, label }: {
  op: string; back: string; locale: "en" | "ar"; children: ReactNode; className?: string; label?: string;
}) {
  return (
    <form action={billingAction} className={className} aria-label={label}>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="op" value={op} />
      {children}
    </form>
  );
}

const TONES: Record<string, StatusTone> = {
  draft: "neutral", issued: "info", partially_paid: "warning", paid: "success", overdue: "danger", credited: "neutral",
  recorded: "success", reversed: "danger",
};

export function BillingStatus({ status }: { status: string }) {
  const t = useTranslations("billing.status");
  return <Badge tone={TONES[status] ?? "neutral"} dot>{t.has(status) ? t(status) : status}</Badge>;
}

export function Money({ minor, locale, currency = "AED", strong }: { minor: string; locale: "en" | "ar"; currency?: string; strong?: boolean }) {
  return <span className={strong ? "font-semibold" : undefined}><Amount minor={minor} currency={currency} locale={locale} /></span>;
}

export const fmtDay = (d: string | null, locale: "en" | "ar") =>
  d ? formatDateTime(new Date(`${d}T12:00:00+04:00`), locale, undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";

export function StatTile({ label, children, tone }: { label: string; children: ReactNode; tone?: "danger" | "success" }) {
  return (
    <div className="grid gap-1 rounded-panel border bg-surface-raised p-4">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className={tone === "danger" ? "text-xl font-semibold text-danger" : tone === "success" ? "text-xl font-semibold text-success" : "text-xl font-semibold"}>
        {children}
      </span>
    </div>
  );
}

export const academyName = (en: string, ar: string | null, locale: "en" | "ar") => (locale === "ar" && ar ? ar : en);
export const today = () => new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10);
export const METHODS = ["bank_transfer", "cash", "card_terminal", "cheque", "other"] as const;
