import type { ReactNode } from "react";
import type { StatusTone } from "@/components/ui/primitives";
import { affiliateAction } from "@/modules/affiliates/server/actions";

export function AffiliateForm({ op, back, locale, children, className, label }: {
  op: string; back: string; locale: "en" | "ar"; children: ReactNode; className?: string; label?: string;
}) {
  return (
    <form action={affiliateAction} className={className} aria-label={label}>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="op" value={op} />
      {children}
    </form>
  );
}

export const AFFILIATE_TONE: Record<string, StatusTone> = { active: "success", suspended: "warning", terminated: "neutral" };
export const fmtDate = (d: string, locale: "en" | "ar") =>
  new Intl.DateTimeFormat(locale === "ar" ? "ar-AE" : "en-GB", { timeZone: "Asia/Dubai", day: "numeric", month: "short", year: "numeric" })
    .format(new Date(`${d.slice(0, 10)}T12:00:00+04:00`));

/** Basis points → "5%" / "2.5%" (string arithmetic only). */
export const pct = (bps: number) => {
  const w = Math.trunc(bps / 100), f = bps % 100;
  return `${w}${f ? `.${String(f).padStart(2, "0").replace(/0$/, "")}` : ""}%`;
};

export const COMMISSION_TONE: Record<string, StatusTone> = { pending: "warning", approved: "info", paid: "success", rejected: "neutral" };

export const PAYOUT_TONE: Record<string, StatusTone> = { draft: "warning", approved: "info", paid: "success", cancelled: "neutral" };
