import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/dates";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";

export type PortalSearch = Record<string, string | string[] | undefined>;
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export const fmtMoney = (minor: string | number, currency: string, locale: "en" | "ar") =>
  isCurrencyCode(currency) ? formatMoney(money(BigInt(minor), currency), locale) : `${minor} ${currency}`;
export const fmtWhen = (iso: string, locale: "en" | "ar") =>
  formatDateTime(new Date(iso), locale, undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const fmtTime = (iso: string, locale: "en" | "ar") =>
  formatDateTime(new Date(iso), locale, undefined, { hour: "2-digit", minute: "2-digit" });

/** ok= / error= notice after a portal action (translation keys only). */
export async function PortalNotice({ sp }: { sp: PortalSearch }) {
  const t = await getTranslations("portal");
  const ok = one(sp.ok), error = one(sp.error);
  if (ok) return <Alert tone="success" role="status">{t.has(`ok.${ok}`) ? t(`ok.${ok}`) : t("ok.saved")}</Alert>;
  if (error) return <Alert tone="danger" role="alert">{t.has(`errors.${error}`) ? t(`errors.${error}`) : t("errors.generic")}</Alert>;
  return null;
}

export const statusTone = (s: string) =>
  ({ confirmed: "success", checked_in: "info", completed: "neutral", cancelled: "danger", expired: "neutral", no_show: "warning", held: "warning", pending_payment: "warning" } as const)[s] ?? "neutral";
