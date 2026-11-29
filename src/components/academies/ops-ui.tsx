import Link from "next/link";
import { useTranslations } from "next-intl";
import { AcademyLogo } from "@/components/academies/academy-logo";
import { Alert, Badge, type StatusTone } from "@/components/ui/primitives";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";
import type { AcademyRef } from "@/modules/academies/server/operations";

/** Shared pieces for the academy operational pages (D-048). Server-component friendly. */

export type Search = Record<string, string | string[] | undefined>;
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** `?ok=` / `?error=` round-trip from the server actions → translated alert (never raw server text). */
export function OpsNotice({ sp }: { sp: Search }) {
  const t = useTranslations("academyOps");
  const ok = one(sp.ok);
  const error = one(sp.error);
  const fields = one(sp.fields);
  if (error) {
    return (
      <Alert tone="danger" role="alert">
        {t.has(`errors.${error}`) ? t(`errors.${error}`) : t("errors.generic")}
        {fields ? <span className="block text-xs opacity-80">{t("errors.checkFields", { fields })}</span> : null}
      </Alert>
    );
  }
  if (ok) return <Alert tone="success">{t.has(`ok.${ok}`) ? t(`ok.${ok}`) : t("ok.saved")}</Alert>;
  return null;
}

export function AcademyName({ academy, locale }: { academy: AcademyRef; locale: string }) {
  return (
    <Link href={`/${locale}/app/academies/${academy.id}`} className="inline-flex min-w-0 items-center gap-2 hover:underline">
      <AcademyLogo
        academyId={academy.id}
        slug={academy.slug}
        name={academy.name}
        color={academy.color}
        logoMode={academy.logoMode}
        logoStoragePath={academy.logoStoragePath}
        size="dropdown"
      />
      <span className="truncate font-medium">{academy.name}</span>
    </Link>
  );
}

const TONES: Record<string, StatusTone> = {
  draft: "neutral",
  pending_approval: "warning",
  active: "success",
  scheduled: "success",
  suspended: "warning",
  expired: "danger",
  ended: "neutral",
  terminated: "danger",
  cancelled: "danger",
  historical: "neutral",
  confirmed: "success",
  checked_in: "info",
  completed: "neutral",
  no_show: "danger",
  held: "warning",
};
export function OpsStatus({ status }: { status: string }) {
  const t = useTranslations("academyOps.status");
  return (
    <Badge dot tone={TONES[status] ?? "neutral"}>
      {t.has(status) ? t(status) : status}
    </Badge>
  );
}

export function fmtMinor(minor: string | null, currency: string, locale: "en" | "ar") {
  if (minor == null) return null;
  return isCurrencyCode(currency) ? formatMoney(money(BigInt(minor), currency), locale) : `${minor} ${currency}`;
}

/** 90 → "1 h 30 min" (localized via the caller's t). */
export function hoursLabel(minutes: number, t: (k: string, v: Record<string, number>) => string) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? t("units.hoursMinutes", { h, m }) : t("units.hours", { h });
}
